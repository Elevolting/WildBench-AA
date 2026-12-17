import { pagedMatrixPng } from "./matrix-paged-png";
import { paintValue } from "../../../../shared/figure-style";
import { type MouseEvent, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Download, ImageDown } from "lucide-react";
import { copyChartPng, exportChartPng } from "../../chart-library/export-chart-png";
import { collectMatrixArtwork, readMatrixArtwork } from "../../matrix-artwork";
import { MatrixFileControls } from "../../matrix-file-controls";
import { matrixThemes } from "../../matrix-presentation";
import { publishedMatrixMarkdown } from "./matrix-publication";
import { exportMatrixCsv, serializeMatrixFile, type MatrixDraft } from "../../matrix-store";
import { downloadJson } from "../../download-json";
import { copyExportText, verifyExportHead, type ExportHead } from "../live-export-head";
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
  source?: ExportHead;
  current: (source: ExportHead) => boolean;
  createCopy: (draft: MatrixDraft) => Promise<boolean>;
}

type PublishSnapshot = Pick<PublishProps, "visuals" | "imageUnavailable" | "blocked" | "creating" | "issue">;

interface CopyFeedback {
  kind: "markdown" | "png";
  snapshot: PublishSnapshot;
}

export function StudioMatrixPublish({ visuals, imageUnavailable, previewRef, colors, issue, onError, creating, blocked,
  source, current: selected, createCopy }: PublishProps) {
  // Use the same validated snapshot as the rendered chart, including edits waiting for a storage lock.
  const { draft, presentation, publication, chartIssue } = visuals;
  const { theme, viewMode } = presentation;
  const themeBg = paintValue(presentation.figureStyle, "background") ?? matrixThemes.find(item => item.id === theme)?.bg;
  const canPublish = !blocked && !issue && publication.publishedRows.length > 0;
  const canPublishImage = canPublish && !imageUnavailable && !chartIssue;
  const [copied, setCopied] = useState<CopyFeedback | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const exporting = pending !== null;
  const busy = useRef(false);
  const snapshot = useMemo(() => ({ visuals, imageUnavailable, blocked, creating, issue }),
    [visuals, imageUnavailable, blocked, creating, issue]);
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

  const verify = source && (async () => {
    const check = () => {
      if (current.current !== snapshot || !selected(source)) throw new Error("矩阵预览已变化，请核对后重新导出。");
    };
    check();
    // A reserved blank document has not yet been written to this library.
    if (source.version !== 0) await verifyExportHead(source);
    check();
  });

  async function exportProject() {
    if (verify) await verify();
    if (issue) throw new Error("本地草稿无法读取，请先下载原稿。");
    const project: MatrixDraft = { ...draft, presentation,
      artwork: readMatrixArtwork(collectMatrixArtwork(draft.spec.rows, draft.artwork,
        row => modelColorOverride(row, colors), visibleBasePublishers)) };
    downloadJson(serializeMatrixFile(project), "wildbench-matrix.json");
  }

  function showCopied(kind: CopyFeedback["kind"]) {
    if (current.current !== snapshot) return;
    setCopied({ kind, snapshot });
    timer.current = window.setTimeout(() => setCopied(null), 2200);
  }

  async function publish(event: MouseEvent<HTMLButtonElement>, action: () => void | Promise<void>) {
    // A complete editable document can still be saved even if all rows are hidden.
    if (event.detail > 1 || busy.current || (action === exportProject ? blocked : !canPublish)) return;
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
    await copyExportText(publishedMatrixMarkdown(draft, presentation), verify);
    showCopied("markdown");
  }

  async function handleCopyPng() {
    await copyChartPng(imageTarget(), themeBg, verify);
    showCopied("png");
  }

  function savePng() {
    return exportChartPng(imageTarget(), `comparison-table-${theme}-${viewMode}.png`, themeBg, verify);
  }

  function savePagedPng() {
    return pagedMatrixPng(imageTarget(), themeBg, { explicitInkWidth: presentation.figureStyle?.frame?.aspectInkWidth,
      sortByWeighted: draft.sortByWeighted }, verify);
  }

  async function handleExportCsv() {
    if (verify) await verify();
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
    <MatrixFileControls blocked={blocked || exporting} creating={creating} onExport={event => void publish(event, exportProject)}
      createCopy={createCopy} onError={onError} />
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
    {viewMode === "table" && publication.visibleIndices.length > 12 && <button type="button" id="studio-matrix-export-pages"
      className={styles.iconBtn} title="每 12 行分一张 PNG，保留表头和当前排序"
      onClick={event => void publish(event, savePagedPng)} disabled={!canPublishImage || exporting}>
      <ImageDown size={14} /> {pending === "studio-matrix-export-pages" ? "分页中…" : "分页 PNG"}
    </button>}
  </>;
}
