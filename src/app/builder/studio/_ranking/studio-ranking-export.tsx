import { defaultPresentation, type RankingPair } from "../../../../shared/ranking-presentation";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { Download, ImageDown } from "lucide-react";
import { rankingCsv } from "../../_leaderboards/ranking-table-export";
import type { RankedModel, StudioPreviewView } from "../../../../shared/ranking";
import { useRankingFile } from "../../_leaderboards/ranking-project-file";
import { copyChartPng, exportChartPng } from "../../chart-library/export-chart-png";
import { downloadJson } from "../../download-json";
import { rankingToMarkdown } from "../../markdown-export";
import { appearanceProject } from "./ranking-appearance";
import type { RankingAppearance } from "./use-ranking-appearance";
import { sameRankingValue } from "../../ranking-merge";
import { StudioCopyButton } from "../../studio-copy-button";
import type { StudioRankingEditor } from "./studio-ranking-editor";
import { copyExportText, verifyExportHead } from "../live-export-head";
import styles from "../../builder.module.css";

interface ExportView {
  editor: StudioRankingEditor;
  comparison: RankingPair;
  appearance: RankingAppearance;
  displayModels: readonly RankedModel[];
  previewCardRef: RefObject<HTMLElement | null>;
  previewTab: StudioPreviewView;
  theme: string;
  themeBg: string;
  canExportImage: boolean;
  blocked: boolean;
}

function exportCsv({ editor: { dataset }, displayModels }: ExportView) {
  if (!displayModels.length) throw new Error("当前范围没有可导出的模型。");
  const csv = rankingCsv(dataset, displayModels);
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${dataset.title.slice(0, 24) || "leaderboard"}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportJson({ editor: { activeBoard }, comparison: { left, right } }: ExportView, serialize: ReturnType<typeof useRankingFile>) {
  const { dataset } = activeBoard;
  const slug = dataset.title.replace(/[^\w\u4e00-\u9fa5-]+/g, "-").slice(0, 32) || "leaderboard";
  const project = left || right ? {
    ...activeBoard, studioPresentation: { ...(activeBoard.studioPresentation ?? defaultPresentation), comparison: { left, right } },
  } : activeBoard;
  downloadJson(serialize(project), `${slug}.json`);
}

function chartCard(view: ExportView): HTMLElement {
  if (!view.canExportImage || !view.previewCardRef.current) throw new Error("请先确认当前图卡中的模型选择。");
  return view.previewCardRef.current;
}

type Verify = () => Promise<void>;

function savePng(view: ExportView, verify?: Verify) {
  return exportChartPng(chartCard(view), `studio-${view.theme}-${view.previewTab}.png`, view.themeBg, verify);
}

function requestedPublication({ editor, appearance, displayModels, comparison }: ExportView) {
  const board = { ...editor.activeBoard, dataset: editor.currentDataset() };
  return {
    project: appearanceProject(board, appearance),
    rows: displayModels.map(row => row.rowId),
    comparison: { left: comparison.left, right: comparison.right },
  };
}

function checkPublication(view: ExportView | null, boardId: string): ExportView {
  if (!view || view.editor.activeBoard.id !== boardId) throw new Error("已切换榜单，请在要导出的榜单上重新操作。");
  const { editor } = view;
  if (view.blocked || editor.writesFor(boardId).length) throw new Error("榜单还有未完成的修改，请确认保存后再导出。");
  const store = editor.latestStore();
  const board = store.boards.find(item => item.id === boardId);
  if (!board || store.activeId !== boardId || !sameRankingValue(board, editor.activeBoard) ||
      !sameRankingValue(board.dataset, editor.dataset)) {
    throw new Error("榜单已变化，请核对最新预览后再导出。");
  }
  return view;
}

interface Copied {
  kind: "markdown" | "png";
  boardId: string;
  updatedAt: string;
  view: StudioPreviewView;
}

export function StudioRankingExport(view: ExportView) {
  const { editor, displayModels, canExportImage } = view;
  const serializeFile = useRankingFile();
  const boardId = editor.activeBoard.id;
  const current = useRef<ExportView | null>(null);
  const busy = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [copied, setCopied] = useState<Copied | null>(null);
  const feedback = copied?.boardId === boardId && copied.updatedAt === editor.activeBoard.updatedAt && copied.view === view.previewTab
    ? copied.kind : null;
  const disabled = view.blocked || pending !== null;
  const exportingPng = pending === "studio-export-png";
  const copyingPng = pending === "studio-copy-png";

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 2200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useLayoutEffect(() => {
    current.current = view;
    return () => { current.current = null; };
  });

  function showCopy(kind: Copied["kind"], source: ExportView) {
    const { activeBoard } = source.editor;
    setCopied({ boardId: activeBoard.id, updatedAt: activeBoard.updatedAt, view: source.previewTab, kind });
  }

  async function copyMarkdown(source: ExportView, verify?: Verify) {
    if (!source.displayModels.length) throw new Error("当前范围没有可复制的模型。");
    const text = rankingToMarkdown(source.editor.dataset, source.displayModels);
    if (verify) await copyExportText(text, verify);
    else await navigator.clipboard.writeText(text);
    showCopy("markdown", source);
  }

  async function copyPng(source: ExportView, verify?: Verify) {
    await copyChartPng(chartCard(source), source.themeBg, verify);
    showCopy("png", source);
  }

  async function publish(event: MouseEvent<HTMLButtonElement>, action: (source: ExportView, verify?: Verify) => void | Promise<void>) {
    if (event.detail > 1 || busy.current || view.blocked) return;
    busy.current = true;
    setPending(event.currentTarget.id);
    setCopied(null);
    editor.setError("");
    try {
      // Blur can submit the last cell just before the click. Read the committed view after its lock releases.
      view.appearance.flushText();
      editor.flushText();
      const writes = editor.writesFor(boardId);
      const requested = writes.length ? requestedPublication(view) : null;
      if (writes.length) {
        if ((await Promise.all(writes)).includes(null)) return;
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      }
      const ready = checkPublication(current.current, boardId);
      if (requested && !sameRankingValue(requested, requestedPublication(ready))) {
        throw new Error("等待保存期间，图表、名单或数据已变化。请确认当前预览后重新操作。");
      }
      const head = ready.editor.numberScope();

      // A delayed successful save proves that revision was written, not that it is still the head.
      // Never refresh over an edit or replace the chosen rows while verifying a live export.
      const store = ready.editor.latestStore();
      const selection = requestedPublication(ready);
      const checkSelection = () => {
        const live = checkPublication(current.current, boardId);
        if (live.editor.latestStore() !== store || !sameRankingValue(selection, requestedPublication(live))) {
          throw new Error("核对期间榜单或预览已变化，请确认后重新操作。");
        }
        return live;
      };
      if (!head) {
        // PNG can wait for a width transition even in a browser-only work.
        // Reject that capture if its selected work or view changed meanwhile.
        const verifyLocalImage = async () => { checkSelection(); };
        return await action(ready, action === savePng || action === copyPng ? verifyLocalImage : undefined);
      }
      const verify = async () => {
        await verifyExportHead(head);
        checkSelection();
      };
      // ClipboardItem must be created during the user gesture. Its payload waits for verification.
      if (action === copyPng || action === copyMarkdown) return await action(ready, verify);
      await verifyExportHead(head);
      await action(checkSelection(), verify);
    } catch (issue) {
      if (current.current?.editor.activeBoard.id !== boardId) return;
      editor.setError(`导出失败。${issue instanceof Error ? issue.message : String(issue)}`);
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  return <div className={styles.toolRow} aria-busy={pending !== null}>
    <button id="studio-export-csv" type="button" className={styles.iconBtn} title={`下载发布名单的 ${displayModels.length} 项`}
      onClick={event => publish(event, exportCsv)} disabled={!displayModels.length || disabled}>
      <Download size={14} /> CSV
    </button>
    <StudioCopyButton id="studio-copy-md" label="Markdown" copied={feedback === "markdown"}
      title={`复制发布名单的 ${displayModels.length} 项`} disabled={!displayModels.length || disabled}
      onClick={event => publish(event, copyMarkdown)} />
    <button id="studio-export-json" type="button" className={styles.iconBtn}
      title="下载完整榜单 JSON，包含全部模型、原始顺序和单榜预览设置"
      onClick={event => publish(event, source => exportJson(source, serializeFile))} disabled={disabled}>
      <Download size={14} /> JSON
    </button>
    <StudioCopyButton id="studio-copy-png" label="复制图片" copied={feedback === "png"} busy={copyingPng}
      title="复制当前预览图卡" disabled={!copyingPng && (!canExportImage || disabled)} onClick={event => publish(event, copyPng)} />
    {/* Keep the initiating button in the focus order while its own request
        waits. The existing busy guard still rejects clicks or reactivation. */}
    <button id="studio-export-png" type="button" className={styles.presetApplyBtn}
      onClick={event => publish(event, savePng)} disabled={!exportingPng && (!canExportImage || disabled)}
      aria-disabled={exportingPng || undefined} aria-busy={exportingPng || undefined}
      style={exportingPng ? { cursor: "progress" } : undefined}
      onKeyDown={event => {
        if ((event.key === "Enter" || event.key === " ") && (exportingPng || event.repeat)) event.preventDefault();
      }}>
      <ImageDown size={14} /> {exportingPng ? "导出中…" : "导出 PNG"}
    </button>
  </div>;
}
