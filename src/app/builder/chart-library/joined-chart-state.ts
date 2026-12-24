import type { WorkSummary } from "../../../shared/work-library";
import type { Item } from "../../../shared/work-items";
import { protectedChartWorkKind, readChartWorkDocument } from "../../../shared/charts/chart-work-document";
import { joinedDirectory, type JoinedChange } from "../joined-item";
import type { ConfirmedFigureUndo } from "../figure-undo";
import { readActiveHead } from "../live-work-head";
import { activeWork } from "../work-attempt";
import { workClient, WorkConflict, ProtectedChartDetailRequired } from "../studio/work-client";
import { readGalleryChartItem } from "./protected-interval-chart-work";
import { pendingCopies, type CopyIntent } from "./chart-copy-intent";
import { readEdits, type ChartEdit } from "./theme-recovery";
import type { LibraryCard } from "./chart-library-session";

type Status = "template" | "loading" | "saving" | "saved" | "conflict" | "failed";
export interface GalleryState {
  rows: Pick<WorkSummary, "id" | "title" | "version">[];
  status: Status;
  error: string;
  base?: Item;
  undo?: JoinedChange;
  confirmedUndo?: ConfirmedFigureUndo;
  dirty: boolean;
  edits?: ReturnType<typeof readEdits>;
  review?: ChartEdit;
  copies?: ReturnType<typeof pendingCopies>;
  copying?: CopyIntent;
  dirtyBeforeCopy?: boolean;
  templateDraft?: LibraryCard;
  previewOrigin?: string;
  protectedInterval?: true;
}
export function cardOf(item: Item, intervalLibrary?: string): LibraryCard {
  if (item.body.kind !== "chart" || item.id !== item.body.id || !Number.isSafeInteger(item.version) || item.version < 1) {
    throw new WorkConflict("工作库图表回执无效。");
  }
  const kind = protectedChartWorkKind(item.body.document);
  if (kind === "protected-paired") throw new WorkConflict("请用原工作库中的受保护原生配对专用入口打开。");
  if (kind === "protected-linked") throw new WorkConflict("请用原工作库中的受保护档位连线专用入口打开。");
  if (kind === "protected-interval" && !intervalLibrary) throw new WorkConflict("请用工作库中的受保护区间专用入口打开。");
  if (intervalLibrary && kind !== "protected-interval") throw new WorkConflict("所选作品不是受保护区间；请使用普通图表入口。");
  const document = readChartWorkDocument(item.body.document);
  const card = { id: item.id, source: "工作库", needsDownload: false, ...document.visual };
  if (document.kind === "protected-interval") {
    if (document.protectedDocument.privateOrigin.source.library !== intervalLibrary) {
      throw new WorkConflict("区间原始来源不在当前工作库；已停止打开。");
    }
    return { ...card, protectedInterval: document.protectedDocument };
  }
  return document.kind === "protected-box" ? { ...card, protectedBox: document.protectedDocument } : card;
}

const visible = (row: WorkSummary) => row.kind === "chart" && row.trashed === false;

export async function galleryRows() {
  return (await joinedDirectory()).filter(visible);
}

export type GallerySelection = {
  base: Item;
  rows?: GalleryState["rows"];
  undo?: JoinedChange;
  confirmedUndo?: ConfirmedFigureUndo;
  previewOrigin?: string;
  intervalLibrary?: string;
};

/** No detail is visible until both the scoped head and the later directory agree with it. */
export async function openGalleryChart(library: string, id: string, interval: { version?: number } | undefined,
    current: () => boolean): Promise<GallerySelection> {
  const check = () => {
    if (!current()) throw new WorkConflict("图表或工作库已切换，请重新选择图表。");
  };
  check();
  const head = await readActiveHead({ library, id, kind: "chart" });
  check();
  if (!head) throw new WorkConflict("图表已移除或版本异常，请刷新工作库目录。");
  if (interval?.version !== undefined && head.version !== interval.version) {
    throw new WorkConflict("所选区间图版本已变化，请刷新目录并重新选择。");
  }
  let base: Item;
  try {
    base = interval ? await readGalleryChartItem(library, id, current) : await workClient.read(id);
  } catch (error) {
    check();
    if (error instanceof ProtectedChartDetailRequired && error.code === "PRIVATE_INTERVAL_CHART_REQUIRED") {
      throw new WorkConflict("此作品须从「打开受保护区间」核对后打开。");
    }
    throw error;
  }
  check();
  const latest = await joinedDirectory();
  check();
  if (activeWork(latest, id, "chart")?.version !== head.version || base?.id !== id || base.body?.id !== id ||
      base.body.kind !== "chart" || base.version !== head.version) {
    throw new WorkConflict("图表已变化，请刷新后重新选择。");
  }
  return { base, rows: latest.filter(visible), intervalLibrary: interval ? library : undefined };
}

export function savedGallerySelection(library: string, previous: GalleryState, selection: GallerySelection) {
  const { base, previewOrigin, intervalLibrary } = selection;
  const card = cardOf(base, intervalLibrary);
  const directory = selection.rows ?? previous.rows;
  const row = { id: base.id, title: card.spec.title, version: base.version };
  const index = directory.findIndex(item => item.id === base.id);
  const rows = index < 0 ? [...directory, row] : directory.with(index, row);
  let { undo, confirmedUndo } = selection;
  if (previous.confirmedUndo && undo === previous.undo) {
    const owner = previous.confirmedUndo;
    if (base.version === owner.version && base.id === owner.workKey) confirmedUndo = owner;
    else undo = undefined;
  }
  const state: GalleryState = { rows, base, undo, confirmedUndo, previewOrigin, copies: pendingCopies(library),
    edits: card.protectedBox || card.protectedInterval ? undefined : readEdits({ library, id: base.id, version: base.version, kind: card.spec.kind }),
    protectedInterval: card.protectedInterval ? true : undefined, status: "saved", error: "", dirty: false };
  return { state, card };
}
