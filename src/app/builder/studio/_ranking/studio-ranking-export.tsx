import { entryFileNote } from "../../../../shared/participant-table";
import { defaultPresentation, type RankingPair } from "../../../../shared/ranking-presentation";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { Download, ImageDown, Smartphone } from "lucide-react";
import { rankingCsv } from "../../_leaderboards/ranking-table-export";
import type { RankedModel, StudioPreviewView, SortDirection } from "../../../../shared/ranking";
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
import toolbar from "../../studio-toolbar.module.css";
import { pagedRankingPng } from "./ranking-paged-png";
import { phoneParticipantLabels } from "./phone-participant-labels";
import { phoneSquareRankingPng, previewPhoneSquareRanking } from "./ranking-phone-square-png";
import phone from "./studio-phone-share.module.css";
import { metricDirectionCaption } from "../../ranking-publication";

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
  formatScore: (score: number) => string;
  source: string;
  direction: SortDirection;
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

function supportsPagedRanking(view: ExportView) {
  return view.previewTab === "index" && view.appearance.presentation.orientation === "horizontal" &&
    view.displayModels.length > 12 && !view.appearance.generationArrow.enabled;
}

function savePagedPng(view: ExportView, verify?: Verify) {
  if (!supportsPagedRanking(view)) throw new Error("仅未开启代际箭头的横向条形榜支持分页。");
  const { dataset } = view.editor;
  const order = dataset.displayOrder === "manual" ? "按自定义顺序" :
    dataset.sortDirection === "asc" ? "分数越低越好" : "分数越高越好";
  return pagedRankingPng(chartCard(view), view.themeBg, view.displayModels.map(row => row.rowId ?? ""), order, verify);
}

function phoneSquareInput(view: ExportView) {
  if (view.previewTab !== "index" || !view.canExportImage || !view.displayModels.length) {
    throw new Error("请先打开排名柱图并确认可发布名单。");
  }
  const { dataset } = view.editor;
  const { presentation } = view.appearance;
  // The phone layout always has its own static metric line and public source.
  // Carry only explicitly authored subtitle segments, not widget hints or the
  // source preset (which could bypass the exported source visibility).
  const subtitle = dataset.studioSubtitle;
  const caption = presentation.showSubtitle && presentation.figureStyle?.frame?.subtitle !== "hidden"
    ? [subtitle?.primary, subtitle?.secondary].flatMap(part => part?.preset === "custom" && part.text
      ? [part.text.replaceAll("{n}", String(view.displayModels.length))] : []).join(" · ")
    : "";
  return {
    title: dataset.title, caption,
    order: dataset.metric + " · " + metricDirectionCaption(dataset) +
      (dataset.displayOrder === "manual" ? " · 自定义顺序" : ""),
    source: presentation.footerMode === "show" && presentation.figureStyle?.frame?.source !== "hidden" ? view.source : undefined,
    direction: view.direction, format: view.formatScore, models: view.displayModels,
    participantLabels: phoneParticipantLabels(dataset.models, view.displayModels),
    watermark: presentation.showWatermark && presentation.figureStyle?.frame?.watermark !== "hidden",
  };
}

function savePhoneSquarePng(view: ExportView, verify?: Verify) {
  return phoneSquareRankingPng(phoneSquareInput(view), verify);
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

type ShareCheck = Readonly<{
  boardId: string;
  head: ReturnType<StudioRankingEditor["numberScope"]>;
  selected: ReturnType<typeof requestedPublication>;
  quality: string | undefined;
}>;
type PhoneReview = {
  check: ShareCheck; title: string; rows: number;
  result?: { imageUrl: string; pages: number }; error?: string;
};

function samePhoneSelection(check: ShareCheck, ready: ExportView) {
  return ready.previewTab === "index" && ready.editor.activeBoard.id === check.boardId &&
    sameRankingValue(check.head, ready.editor.numberScope()) &&
    sameRankingValue(check.selected, requestedPublication(ready)) &&
    check.quality === document.documentElement.dataset.pngQuality;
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
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const reviewImage = useRef<string | null>(null);
  const reviewEpoch = useRef(0);
  const [review, setReview] = useState<PhoneReview | null>(null);
  const feedback = copied?.boardId === boardId && copied.updatedAt === editor.activeBoard.updatedAt && copied.view === view.previewTab
    ? copied.kind : null;
  const disabled = view.blocked || pending !== null;
  const exportingPng = pending === "studio-export-png";
  const copyingPng = pending === "studio-copy-png";
  const pagingPng = pending === "studio-ranking-export-paged-png";
  const phonePaging = pending === "studio-phone-share-confirm";

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 2200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useLayoutEffect(() => {
    current.current = view;
    return () => { current.current = null; };
  });

  useEffect(() => () => {
    reviewEpoch.current++;
    if (reviewImage.current) URL.revokeObjectURL(reviewImage.current);
  }, []);

  function releasePhoneReview() {
    reviewEpoch.current++;
    if (reviewImage.current) URL.revokeObjectURL(reviewImage.current);
    reviewImage.current = null;
    setReview(null);
  }

  function openPhoneReview(origin?: HTMLDialogElement) {
    const modal = reviewDialog.current;
    const activeDialogs = document.querySelectorAll("dialog:modal");
    if (!modal || modal.open || busy.current ||
        (origin ? activeDialogs.length !== 1 || activeDialogs[0] !== origin : activeDialogs.length)) return;
    let ready: ExportView;
    try { ready = checkPublication(current.current, boardId); }
    catch (issue) {
      editor.setError(issue instanceof Error ? issue.message : String(issue));
      return;
    }
    const ticket = ++reviewEpoch.current;
    const check = { boardId, head: ready.editor.numberScope(), selected: requestedPublication(ready),
      quality: document.documentElement.dataset.pngQuality };
    const initial = { check, title: ready.editor.dataset.title, rows: ready.displayModels.length };
    setReview(initial);
    modal.showModal();
    void (async () => {
      try {
        const shown = await previewPhoneSquareRanking(phoneSquareInput(ready));
        if (reviewEpoch.current !== ticket || !modal.open) return;
        const now = checkPublication(current.current, boardId);
        if (!samePhoneSelection(check, now)) throw new Error("榜单已变化，请关闭后重新预览。");
        const imageUrl = URL.createObjectURL(shown.image);
        reviewImage.current = imageUrl;
        setReview({ ...initial, result: { imageUrl, pages: shown.pages } });
      } catch (issue) {
        if (reviewEpoch.current === ticket && modal.open) {
          setReview({ ...initial, error: issue instanceof Error ? issue.message : String(issue) });
        }
      }
    })();
  }

  useEffect(() => {
    const fromDirectory = (event: Event) => {
      if (!(event instanceof CustomEvent) || !(event.target instanceof HTMLButtonElement) ||
          event.target.id !== "studio-ranking-export-phone-square") return;
      const requested = event.detail;
      const scope = current.current?.editor.numberScope();
      if (!scope || requested?.boardId !== boardId || requested.library !== scope.library ||
          requested.version !== scope.version || !(requested.origin instanceof HTMLDialogElement)) return;
      openPhoneReview(requested.origin);
    };
    document.addEventListener("wildbench-phone-review", fromDirectory);
    return () => document.removeEventListener("wildbench-phone-review", fromDirectory);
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

  async function publish(event: MouseEvent<HTMLButtonElement>, action: (source: ExportView, verify?: Verify) => void | Promise<void>, reportFailure?: (error: string) => void) {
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
        return await action(ready, action === savePng || action === copyPng || action === savePagedPng || action === savePhoneSquarePng ? verifyLocalImage : undefined);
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
      const error = `导出失败。${issue instanceof Error ? issue.message : String(issue)}`;
      if (reportFailure) reportFailure(error);
      else editor.setError(error);
    } finally {
      busy.current = false;
      setPending(null);
    }
  }

  return <div className={toolbar.rankingExport} aria-busy={pending !== null}>
    <div id="studio-ranking-image-export" data-share-board={boardId} data-share-view={view.previewTab}
      tabIndex={-1} className={toolbar.rankingExportImages} role="group"
      aria-label={view.previewTab === "index" ? "图片导出" : "图片导出。手机方形分页请从榜单预览导出。"}>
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
    {view.previewTab === "index" && displayModels.length > 0 &&
      <button id="studio-ranking-export-phone-square" type="button" className={styles.iconBtn}
        title="确认榜单、页数和首页后，再下载适合手机分享的方形分页"
        disabled={!canExportImage || disabled} aria-haspopup="dialog"
        onKeyDown={event => { if ((event.key === "Enter" || event.key === " ") && event.repeat) event.preventDefault(); }}
        onClick={() => openPhoneReview()}>
        <Smartphone size={14} /> 手机分享 · 方形分页
      </button>}
    {view.previewTab === "index" && view.appearance.presentation.orientation === "horizontal" && displayModels.length > 12 &&
      <button id="studio-ranking-export-paged-png" type="button" className={styles.iconBtn}
        title={view.appearance.generationArrow.enabled ? "请先关闭代际箭头，避免跨页指向错误" : "每页最多 12 项，保留全榜顺序和比例"}
        disabled={!pagingPng && (!supportsPagedRanking(view) || !canExportImage || disabled)}
        aria-disabled={pagingPng || undefined} aria-busy={pagingPng || undefined}
        onKeyDown={event => { if ((event.key === "Enter" || event.key === " ") && (pagingPng || event.repeat)) event.preventDefault(); }}
        onClick={event => publish(event, savePagedPng)}>
        <ImageDown size={14} /> {pagingPng ? "正在分页…" : "分页导出 PNG"}
      </button>}
    {view.previewTab === "index" && view.appearance.presentation.orientation === "horizontal" && displayModels.length > 12 &&
      view.appearance.generationArrow.enabled && <small>关闭代际箭头后可分页，避免跨页指向错误。</small>}
    </div>
    <div className={toolbar.rankingExportData} role="group" aria-label="数据与复制">
    <button id="studio-export-csv" type="button" className={styles.iconBtn} title={`下载发布名单的 ${displayModels.length} 项`}
      onClick={event => publish(event, exportCsv)} disabled={!displayModels.length || disabled}>
      <Download size={14} /> {displayModels.some(r=>r.participant)?"参评 CSV":"CSV"}
    </button>
    {displayModels.some(r=>r.participant) && <small>{entryFileNote}</small>}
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
    </div>
    <dialog ref={reviewDialog} className={phone.review} aria-labelledby="studio-phone-share-title"
      onClose={releasePhoneReview} onCancel={event => { if (phonePaging) event.preventDefault(); }}>
      <header>
        <h2 id="studio-phone-share-title">手机分享预览</h2>
        <button type="button" autoFocus aria-label="关闭手机分享预览" disabled={phonePaging}
          onClick={() => reviewDialog.current?.close()}>关闭</button>
      </header>
      <div className={phone.body}>
        {review && <>
          <strong className={phone.title}>{review.title}</strong>
          {review.result && <p>共 {review.rows} 项 · {review.result.pages} 页 <small>· 仅预览首页</small></p>}
          {review.result ?
            // eslint-disable-next-line @next/next/no-img-element -- The preview uses the exact local PNG blob, not a network image.
            <img src={review.result.imageUrl} width={390} height={390} alt={"第 1 页：" + review.title} /> :
            !review.error && <p role="status">正在绘制首页…</p>}
          {review.error && <p role="alert">{review.error}</p>}
        </>}
      </div>
      <footer>
        <button id="studio-phone-share-confirm" type="button" disabled={!review?.result || phonePaging || Boolean(review.error)}
          onKeyDown={event => { if ((event.key === "Enter" || event.key === " ") && event.repeat) event.preventDefault(); }}
          onClick={event => {
            if (!review?.result) return;
            void publish(event, async (now, verify) => {
              if (!samePhoneSelection(review.check, now)) throw new Error("榜单、范围或画质已变化，请关闭后重新预览。");
              await savePhoneSquarePng(now, verify);
              reviewDialog.current?.close();
            }, error => setReview(previous => previous ? { ...previous, error } : previous));
          }}>{phonePaging ? "正在导出…" : "下载方形 ZIP"}</button>
      </footer>
    </dialog>
  </div>;
}
