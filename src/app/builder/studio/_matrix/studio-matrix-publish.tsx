import { type MouseEvent, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Download, ImageDown } from "lucide-react";
import { copyChartPng, exportChartPng } from "../../chart-library/export-chart-png";
import { collectMatrixArtwork, readMatrixArtwork } from "../../matrix-artwork";
import { MatrixFileControls } from "../../matrix-file-controls";
import { matrixThemes } from "../../matrix-presentation";
import { publishedMatrixMarkdown } from "./matrix-publication";
import { exportMatrixCsv, type MatrixDraft } from "../../matrix-store";
import { visibleBasePublishers } from "../../model-attribution-mark";
import { modelColorOverride, type ModelColorsSnapshot } from "../../model-colors";
import { StudioCopyButton } from "../../studio-copy-button";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import styles from "../../builder.module.css";

interface PublishProps {
  visuals: MatrixVisuals;
  imageUnavailable: boolean;
  previewRef: RefObject<HTMLElement | null>;
  colors: ModelColorsSnapshot["colors"];
  issue: string | null;
  onError: (message: string) => void;
  creating: boolean;
  blocked?: boolean;
  createCopy: (draft: MatrixDraft) => Promise<boolean>;
}

type PublishSnapshot = Pick<PublishProps, "visuals" | "imageUnavailable">;

interface CopyFeedback {
  kind: "markdown" | "png";
  snapshot: PublishSnapshot;
}

export function StudioMatrixPublish({ visuals, imageUnavailable, previewRef, colors, issue, onError, creating, blocked, createCopy }: PublishProps) {
  // Use the same validated snapshot as the rendered chart, including edits waiting for a storage lock.
  const { draft, presentation, publication, chartIssue } = visuals;
  const { theme, viewMode } = presentation;
  const themeBg = matrixThemes.find(item => item.id === theme)?.bg;
  const canPublish = !blocked && !issue && publication.publishedRows.length > 0;
  const canPublishImage = canPublish && !imageUnavailable && !chartIssue;
  const [copied, setCopied] = useState<CopyFeedback | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const exporting = pending !== null;
  const busy = useRef(false);
  const snapshot = useMemo(() => ({ visuals, imageUnavailable }), [visuals, imageUnavailable]);
  const current = useRef<PublishSnapshot | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const copiedMarkdown = copied?.snapshot === snapshot && copied.kind === "markdown";
  const copiedPng = copied?.snapshot === snapshot && copied.kind === "png";

  useLayoutEffect(() => {
    current.current = snapshot;
    return () => {
      current.current = null;
      window.clearTimeout(timer.current);
    };
  }, [snapshot]);

  function exportDraft(): MatrixDraft {
    if (issue) throw new Error("本地草稿无法读取，请先下载原稿。");
    return { ...draft, presentation,
      artwork: readMatrixArtwork(collectMatrixArtwork(draft.spec.rows, draft.artwork,
        row => modelColorOverride(row, colors), visibleBasePublishers)) };
  }

  function showCopied(kind: CopyFeedback["kind"]) {
    if (current.current !== snapshot) return;
    setCopied({ kind, snapshot });
    timer.current = window.setTimeout(() => setCopied(null), 2200);
  }

  async function publish(event: MouseEvent<HTMLButtonElement>, action: () => void | Promise<void>) {
    if (event.detail > 1 || busy.current || !canPublish) return;
    busy.current = true;
    window.clearTimeout(timer.current);
    setCopied(null);
    setPending(event.currentTarget.id);
    onError("");
    try {
      await action();
    } catch (error) {
      if (current.current === snapshot) onError(error instanceof Error ? error.message : String(error));
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  function imageTarget() {
    if (!previewRef.current || !canPublishImage) throw new Error("当前矩阵预览无法导出图片。");
    return previewRef.current;
  }

  async function copyMarkdown() {
    await navigator.clipboard.writeText(publishedMatrixMarkdown(draft, presentation));
    showCopied("markdown");
  }

  async function handleCopyPng() {
    await copyChartPng(imageTarget(), themeBg);
    showCopied("png");
  }

  function savePng() {
    return exportChartPng(imageTarget(), `comparison-table-${theme}-${viewMode}.png`, themeBg);
  }

  function handleExportCsv() {
    const csv = exportMatrixCsv(publication.previewSpec, publication.effectiveWeights, publication.publishedRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${publication.previewSpec.title.slice(0, 24) || "comparison-table"}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <>
    <MatrixFileControls blocked={blocked} creating={creating} draftForExport={exportDraft} createCopy={createCopy} onError={onError} />
    <button type="button" id="studio-matrix-export-csv" className={styles.iconBtn} disabled={!canPublish || exporting} onClick={event => void publish(event, handleExportCsv)}>
      <Download size={14} /> CSV
    </button>
    <StudioCopyButton id="studio-matrix-copy-md" label="Markdown" copied={copiedMarkdown}
      title={`复制发布名单的 ${publication.publishedRows.length} 行`} disabled={!canPublish || exporting}
      onClick={event => void publish(event, copyMarkdown)} />
    <StudioCopyButton id="studio-matrix-copy-png" label="复制图片" copied={copiedPng}
      title="复制当前矩阵图卡" disabled={!canPublishImage || exporting}
      onClick={event => void publish(event, handleCopyPng)} />
    <button type="button" id="studio-matrix-export-png" className={styles.presetApplyBtn} onClick={event => void publish(event, savePng)} disabled={!canPublishImage || exporting}>
      <ImageDown size={14} /> {pending === "studio-matrix-export-png" ? "导出中…" : "导出 PNG"}
    </button>
  </>;
}
