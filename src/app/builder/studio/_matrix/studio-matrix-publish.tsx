import { entryFileNote } from "../../../../shared/participant-table";
import { pagedMatrixPng } from "./matrix-paged-png";
import { paintValue } from "../../../../shared/figure-style";
import { type MouseEvent, type ReactNode, type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Download, ImageDown } from "lucide-react";
import { copyChartPng, exportChartPng } from "../../chart-library/export-chart-png";
import { collectMatrixArtwork, readMatrixArtwork } from "../../matrix-artwork";
import { MatrixFileControls } from "../../matrix-file-controls";
import { StudioIntervalFileRestore } from "./studio-interval-file-restore";
import { prepareStudioIntervalMatrix } from "./studio-interval-work";
import { matrixThemes } from "../../matrix-presentation";
import { handoffMarkdownScope, publishedMatrixMarkdown } from "./matrix-publication";
import { exportMatrixCsv, serializeMatrixFile, type MatrixDraft } from "../../matrix-store";
import { downloadJson } from "../../download-json";
import { copyExportText, verifyExportHead, type ExportHead } from "../live-export-head";
import { visibleBasePublishers } from "../../model-attribution-mark";
import { modelColorOverride, type ModelColorsSnapshot } from "../../model-colors";
import { downloadButton, DownloadStatus, StudioCopyButton } from "../../studio-copy-button";
import { HandoffMarkdownPicker } from "./handoff-markdown-picker";
import { handoffMarkdownTarget } from "./handoff-markdown-target";
import type { MatrixSession } from "./studio-matrix-session";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import { CompactTools } from "../../compact-tools";
import styles from "../../builder.module.css";

interface PublishProps {
  children: ReactNode;
  visuals: MatrixVisuals;
  imageUnavailable: boolean;
  previewRef: RefObject<HTMLElement | null>;
  colors: ModelColorsSnapshot["colors"];
  issue: string | null;
  onError: (message: string) => void;
  creating: boolean;
  blocked?: boolean;
  source?: ExportHead;
  handoffSession?: MatrixSession;
  current: (source: ExportHead) => boolean;
  createCopy: (draft: MatrixDraft) => Promise<boolean>;
}

type PublishSnapshot = Pick<PublishProps, "visuals" | "imageUnavailable" | "blocked" | "creating" | "issue">;

interface PublishFeedback {
  kind: "markdown" | "png" | "download";
  snapshot: PublishSnapshot;
}

export function StudioMatrixPublish({ visuals, imageUnavailable, previewRef, colors, issue, onError, creating, blocked,
  source, current: selected, createCopy, handoffSession, children }: PublishProps) {
  // Use the same validated snapshot as the rendered chart, including edits waiting for a storage lock.
  const { draft, presentation, publication, chartIssue } = visuals;
  const { theme, viewMode } = presentation;
  const themeBg = paintValue(presentation.figureStyle, "background") ?? matrixThemes.find(item => item.id === theme)?.bg;
  const privateInterval = draft.intervalTransfer !== undefined;
  const privateDerived = Boolean(draft.fixedSideOrigin || draft.gainOrigin);
  const combinationWithoutVisible = draft.spec.rows.some(row=>row.participant) && !publication.publishedRows.some(r=>r.row.participant);
  const canExportInterval = Boolean(privateInterval && source?.version && !blocked && !issue);
  const canPublish = !privateInterval && !blocked && !issue && publication.publishedRows.length > 0;
  const markdownScope = handoffMarkdownScope(draft, presentation);
  const [scopeOpen, setScopeOpen] = useState(false);
  const scopeLock = useRef(false);
  const changeScopeLock = useCallback((locked:boolean) => {
    scopeLock.current = locked; setScopeOpen(locked);
  }, []);
  const canCopyMarkdown = markdownScope ? !privateInterval && !blocked && !issue && !markdownScope.issue : canPublish;
  const canPublishImage = !imageUnavailable && (privateInterval
    ? canExportInterval && draft.spec.rows.some(row => !row.hidden) : canPublish && !chartIssue);
  const [feedback, setFeedback] = useState<PublishFeedback | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const exporting = pending !== null;
  const busy = useRef(false);
  const snapshot = useMemo(() => ({ visuals, imageUnavailable, blocked, creating, issue }),
    [visuals, imageUnavailable, blocked, creating, issue]);
  const current = useRef<PublishSnapshot | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const delivered = feedback?.snapshot === snapshot ? feedback.kind : undefined;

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
    if (draft.privateHandoff) throw new TypeError("私有交接完整档案不能通过普通矩阵导出。");
    if (verify) await verify();
    if (issue) throw new Error("本地草稿无法读取，请先下载原稿。");
    const project: MatrixDraft = { ...draft, presentation,
      artwork: readMatrixArtwork(collectMatrixArtwork(draft.spec.rows, draft.artwork,
        row => modelColorOverride(row, colors), visibleBasePublishers)) };
    downloadJson(serializeMatrixFile(project), "wildbench-matrix.json");
  }

  async function exportIntervalProject() {
    if (!verify || !canExportInterval) throw new Error("请先加入并核对已保存的区间矩阵。");
    await verify();
    downloadJson(prepareStudioIntervalMatrix(draft).raw, "wildbench-interval-matrix-v3.json");
  }

  function showFeedback(kind: PublishFeedback["kind"]) {
    if (current.current !== snapshot) return;
    setFeedback({ kind, snapshot });
    timer.current = window.setTimeout(() => setFeedback(null), 2200);
  }

  async function publish(event: MouseEvent<HTMLButtonElement>, action: () => void | Promise<void>) {
    // A complete editable document can still be saved even if all rows are hidden.
    const allowed = action === exportProject ? !blocked && !privateInterval && !draft.privateHandoff
      : action === exportIntervalProject ? canExportInterval
      : action === copyMarkdown ? canCopyMarkdown && !scopeLock.current
      : action === savePng || action === handleCopyPng || action === savePagedPng ? canPublishImage : canPublish;
    if (event.detail > 1 || busy.current || !allowed) return;
    busy.current = true;
    window.clearTimeout(timer.current);
    setFeedback(null);
    setPending(event.currentTarget.id);
    onError("");
    try {
      await action();
      if (action !== copyMarkdown && action !== handleCopyPng) showFeedback("download");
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
    showFeedback("markdown");
  }

  async function handleCopyPng() {
    await copyChartPng(imageTarget(), themeBg, verify);
    showFeedback("png");
  }

  function savePng() {
    return exportChartPng(imageTarget(), `comparison-table-${theme}-${viewMode}.png`, themeBg, verify);
  }

  function savePagedPng() {
    return pagedMatrixPng(imageTarget(), themeBg, { explicitInkWidth: presentation.figureStyle?.frame?.aspectInkWidth,
      sortByWeighted: draft.sortByWeighted }, verify);
  }

  async function handleExportCsv() {
    if (privateDerived) throw new TypeError("固定侧或增益来源须保存完整可编辑 JSON。");
    if (verify) await verify();
    const csv = exportMatrixCsv(publication.previewSpec, publication.effectiveWeights, publication.publishedRows,{draft,visibleIndices:publication.visibleIndices});
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${publication.previewSpec.title.slice(0, 24) || "comparison-table"}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <>
    <DownloadStatus id="studio-matrix-download-status" pending={pending} done={delivered === "download"} />
    <StudioCopyButton id="studio-matrix-copy-png" label="复制图片" copied={delivered === "png"} busy={pending === "studio-matrix-copy-png"}
      title="复制当前矩阵图卡" disabled={!canPublishImage || exporting}
      onClick={event => void publish(event, handleCopyPng)} />
    <button type="button" {...downloadButton("studio-matrix-export-png", pending, !canPublishImage)} className={styles.presetApplyBtn} onClick={event => void publish(event, savePng)}>
      <ImageDown size={14} /> {pending === "studio-matrix-export-png" ? "导出中…" : "导出 PNG"}
    </button>
    {!privateInterval && viewMode === "table" && publication.visibleIndices.length > 12 && <button type="button" {...downloadButton("studio-matrix-export-pages", pending, !canPublishImage)}
      className={styles.iconBtn} title="每 12 行分一张 PNG，保留表头和当前排序"
     onClick={event => void publish(event, savePagedPng)}>
      <ImageDown size={14} /> {pending === "studio-matrix-export-pages" ? "分页中…" : "分页 PNG"}
    </button>}
    <CompactTools id="studio-matrix-files" label="导入与分享">
      <MatrixFileControls exportPending={pending} blocked={blocked || privateInterval || Boolean(draft.privateHandoff)} creating={creating} onExport={event => void publish(event, exportProject)}
        createCopy={createCopy} onError={onError} />
      {draft.privateHandoff&&<small>私有交接档案在作品中心保存与重开；为避免泄露完整原来源，不使用普通矩阵 JSON 导出。可导出当前图像。</small>}
      {source && <StudioIntervalFileRestore key={source.library} library={source.library}
        blocked={Boolean(blocked || exporting || creating)} createCopy={createCopy} onError={onError} />}
      {(draft.spec.kind === "baseline" || draft.spec.kind === "cumulative") && <small>CSV 仅含原始数值；完整原图型定义及参考线请使用可编辑 JSON。</small>}
      {privateInterval && <>
        <button type="button" {...downloadButton("studio-interval-export-json", pending, !canExportInterval)} className={styles.iconBtn}
         onClick={event => void publish(event, exportIntervalProject)}><Download size={14} /> 区间原值 v3 JSON</button>
        <small>区间恢复用专用 JSON；普通 CSV / Markdown 不包含原名次，不在此导出。</small>
      </>}
      <button type="button" {...downloadButton("studio-matrix-export-csv", pending, !canPublish || privateDerived || combinationWithoutVisible)} className={styles.iconBtn} onClick={event => void publish(event, handleExportCsv)}>
        <Download size={14} /> {publication.publishedRows.some(r=>r.row.participant)?"参评 CSV":"CSV"}
      </button>
      {draft.privateHandoff ? <small>普通 CSV 不包含已交接的档案；此处不提供 CSV 或完整 JSON。</small> : privateDerived ? <small>固定侧／增益图来源须使用完整可编辑 JSON；普通 CSV 不保留冻结测量和声明。</small> : combinationWithoutVisible ? <small>可见名单没有组合项；普通 CSV 不保留本稿参评声明，请导出完整可编辑 JSON。</small> : publication.publishedRows.some(r=>r.row.participant) && <small>{entryFileNote}</small>}
      {draft.privateHandoff && handoffSession && source && <HandoffMarkdownPicker
        key={JSON.stringify([source.library,source.id,handoffSession.sessionKey])} begin={()=>handoffMarkdownTarget(handoffSession)}
        canOpen={()=>!busy.current && current.current === snapshot && selected(source)} disabled={Boolean(blocked || creating || issue || exporting || handoffSession.saveStatus.state !== "saved")}
        onLock={changeScopeLock} />}
      <StudioCopyButton id="studio-matrix-copy-md" label="Markdown" copied={delivered === "markdown"} busy={pending === "studio-matrix-copy-md"}
        title={scopeOpen ? "请先保存或取消待确认的分享范围。" : markdownScope?.issue ?? markdownScope?.label ?? `复制发布名单的 ${publication.publishedRows.length} 行`} disabled={scopeOpen || !canCopyMarkdown || exporting}
        onClick={event => void publish(event, copyMarkdown)} />
      {children}
    </CompactTools>
  </>;
}
