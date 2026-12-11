"use client";

import dynamic from "next/dynamic";
import { type CSSProperties, type ChangeEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowDown,
  ArrowDownWideNarrow,
  ArrowUp,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Download,
  GripVertical,
  ImageDown,
  ImagePlus,
  LayoutGrid,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Undo2,
} from "lucide-react";

import { catalogDisplayName, catalogPublisherLabel, hasRankingModel } from "./catalog-display-name";
import { copyChartPng, exportChartPng } from "./chart-library/export-chart-png";
import { resolveModelColor, type ColorPaletteMode } from "./color-palette";
import { modelColorOverride, useModelColors } from "./model-colors";
import { CompareView } from "./compare-view";
import { CostChart, visibleCostModels, type ScatterLabelMode } from "./cost-chart";
import {
  fileToLogoDataUrl,
  removeCustomLogo,
  setCustomLogo,
  getCustomLogo,
  useCustomProviders,
} from "./custom-logos";
import { csvCell } from "./delimited-table";
import { downloadJson } from "./download-json";
import type { LeaderboardPreset } from "./leaderboard-presets";
import {
  createBlankDataset,
  createBoard,
  defaultLeaderboardStore,
  deleteBoard,
  disabledGenerationArrow,
  duplicateBoard,
  exportedRankingMetrics,
  formatPasteReport,
  loadLeaderboardStore,
  mergeLeaderboardDataset,
  parsePastedTable,
  pastedLeaderboard,
  pasteNeedsDirection,
  subscribeLeaderboardStore,
  updateLeaderboardStore,
  updateBoardCustomColors,
  updateBoardDataset,
  updateBoardGenerationArrow,
  updateBoardStudioPreview,
  updateBoardWatermarkPosition,
  type LeaderboardStoreState,
  type GenerationArrow,
  type PasteNumberFormat,
  type WatermarkPosition,
} from "./leaderboard-store";
import { PasteNumberFormatField } from "./paste-number-format";
import { PasteScoreMappingField, usePasteError, usePasteScoreMapping, type PasteErrorField } from "./paste-score-mapping";
import {
  serializeLeaderboardBackup,
  type RankedModel,
  type RankingDataset,
  type StudioPreview,
  type StudioPreviewView,
  type StudioScoreSuffix,
  type StudioSubtitle,
  type StudioSubtitlePosition,
  STUDIO_SUBTITLE_PRESETS,
  STUDIO_SUBTITLE_TEXT_LIMIT,
  formatScore,
  knownCostModels,
  providerBrand,
} from "./model-ranking";
import { ModelLibraryPicker } from "./model-library-picker";
import { ModelLabelEditor } from "./model-label-editor";
import { ModelCapsuleEditor } from "./model-capsule-editor";
import { NewRankingRow } from "./new-ranking-row";
import { ProviderCapsuleField } from "./provider-capsule-picker";
import { collectCustomEfforts } from "./model-label";
import type { ModelPreset } from "./model-preset-entries";
import { PresetGallery } from "./preset-gallery";
import { ProviderLibraryModal } from "./provider-library-modal";
import { ChartSubBar, ScoreChart } from "./score-chart";
import { SingleQuadrantMatrixView } from "./studio-advanced-comparisons";
import { navigateChartTabs } from "./chart-tab-navigation";
import { StudioBudgetCoverage, StudioScoreDistribution } from "./studio-distribution-views";
import { StudioProviderDistribution } from "./studio-provider-distribution";
import { LollipopRankingChart, MultiModelCompareView, ProviderAggregateView } from "./studio-extra-views";
import { useRankingUndo } from "./use-ranking-undo";
import { preserveMeasurement } from "./score-measurement";
import { useStudioDrawer } from "./use-studio-drawer";
import { WorkspaceHeader } from "./workspace-header";
import { metricDirectionCaption, publicationOrderLabel, publicationRows, publicationSource } from "./ranking-publication";
import { rankingToMarkdown } from "./markdown-export";
import { changeRankingQuery, useRankingQuery } from "./ranking-browser-state";
import { moveRankingRow, RankingReorderList, useRankingDrag } from "./ranking-reorder";
import { SingleCiWhiskerView } from "./studio-publishing-views";
import { ClevelandDotRankingView, GapToLeaderRankingView, PodiumLeaderboardView, TierListRankingView } from "./studio-ranking-styles";
import { formatStudioSubtitle, STUDIO_SUBTITLE_LABELS } from "./studio-subtitle";
import { StudioColumnHeader, StudioHiddenRows, StudioRowVisibility } from "./studio-table-controls";
import { RankingNumberInput, useRankingNumberDrafts, type RankingNumberField } from "./studio-number-drafts";
import { MAX_SPLIT_WIDTH, MIN_SPLIT_WIDTH, useStudioSplitWidth } from "./use-studio-split";
import styles from "./builder.module.css";
import motion from "./motion.module.css";

type InspectorTab = "data" | "style" | "axes";
type StudioTheme = "aa" | "dark" | "warm" | "academic";
type PreviewWidth = "auto" | "960" | "780" | "520";
type FooterMode = "export-hide" | "hidden" | "show";

interface RankingPasteDraft {
  text: string;
  format: PasteNumberFormat;
  open: boolean;
}

const emptyPasteDraft: RankingPasteDraft = { text: "", format: "decimal-point", open: false };

const THEME_OPTIONS: readonly { id: StudioTheme; label: string; bg: string; swatch: string }[] = [
  { id: "aa", label: "AA 经典白", bg: "#ffffff", swatch: "linear-gradient(135deg, #ffffff 55%, #8842fd 55%)" },
  { id: "dark", label: "极客暗黑", bg: "#0f172a", swatch: "linear-gradient(135deg, #0f172a 55%, #38bdf8 55%)" },
  { id: "warm", label: "暖纸编辑", bg: "#faf7f2", swatch: "linear-gradient(135deg, #faf7f2 55%, #b45309 55%)" },
  { id: "academic", label: "学术极简", bg: "#ffffff", swatch: "linear-gradient(135deg, #ffffff 55%, #111111 55%)" },
];

type PendingRankingDraft = {
  boardId: string;
  base: RankingDataset;
  dataset: RankingDataset;
  customColors: Record<string, string>;
};

const StudioMatrixMode = dynamic(() => import("./studio-matrix-mode").then(module => module.StudioMatrixMode), { ssr: false });

function subscribeBrowserLocation(update: () => void) {
  window.addEventListener("popstate", update);
  return () => window.removeEventListener("popstate", update);
}

function hasMatrixLink() {
  return new URLSearchParams(window.location.search).has("matrix");
}

function noMatrixLink() {
  return false;
}

export function StudioWorkspace({ example, entry }: { example: RankingDataset; entry?: "progression" | "poster" }) {
  const split = useStudioSplitWidth();
  const serverSnapshot = useMemo<LeaderboardStoreState>(
    () => defaultLeaderboardStore(example, ""),
    [example],
  );
  const store = useSyncExternalStore(
    subscribeLeaderboardStore,
    () => loadLeaderboardStore(example, ""),
    () => serverSnapshot,
  );

  useCustomProviders();

  const matrixLink = useSyncExternalStore(subscribeBrowserLocation, hasMatrixLink, noMatrixLink);
  const [selectedStudioMode, setStudioMode] = useState<"ranking" | "matrix" | null>(null);
  const studioMode = selectedStudioMode ?? (entry === "poster" || matrixLink ? "matrix" : "ranking");
  const rankingQuery = useRankingQuery();
  const [topN, setTopN] = useState(0);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(entry === "progression" ? "style" : "data");
  const drawer = useStudioDrawer();
  const editorCollapsed = drawer.collapsed;

  // Pro styling & canvas state
  const [theme, setTheme] = useState<StudioTheme>("aa");
  const [previewWidth, setPreviewWidth] = useState<PreviewWidth>("auto");
  const [orientation, setOrientation] = useState<"vertical" | "horizontal">("vertical");
  const [paletteMode, setPaletteMode] = useState<ColorPaletteMode>("provider");
  const [labelPosition, setLabelPosition] = useState<"auto" | "top" | "inside">("auto");
  const [barRadius, setBarRadius] = useState<number>(4);
  const [showGrid, setShowGrid] = useState(true);
  const [footerMode, setFooterMode] = useState<FooterMode>("show");
  const [showWatermark, setShowWatermark] = useState(true);
  const [showSubtitle, setShowSubtitle] = useState(true);
  const [watermarkText, setWatermarkText] = useState("");
  const [connectEfforts, setConnectEfforts] = useState(false);
  const [reorderOpen, setReorderOpen] = useState(false);

  // Axes & annotation state
  const [xScaleMode, setXScaleMode] = useState<"log" | "linear">("log");
  const [yBaselineMode, setYBaselineMode] = useState<"auto" | "zero">("auto");
  const [labelPreference, setLabelMode] = useState<ScatterLabelMode | null>(null);
  const [refValueInput, setRefValueInput] = useState("");
  const [refLabel, setRefLabel] = useState("参考基线");
  const [highlightNames, setHighlightNames] = useState<string[]>([]);

  const [pasteDrafts, setPasteDrafts] = useState<ReadonlyMap<string, RankingPasteDraft>>(() => new Map());
  const [batchRowsOpen, setBatchRowsOpen] = useState(false);
  const [capsule, setCapsule] = useState<{ boardId: string; rowId: string | null } | null>(null);
  const pasteError = usePasteError("studio");
  const [presetOpen, setPresetOpen] = useState(false);
  const [providerLibOpen, setProviderLibOpen] = useState(false);
  const [modelLibOpen, setModelLibOpen] = useState(false);
  const [newRowBoardId, setNewRowBoardId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [copiedPng, setCopiedPng] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingDrafts, setPendingDrafts] = useState<ReadonlyMap<string, PendingRankingDraft>>(() => new Map());
  const pendingDraftsRef = useRef(pendingDrafts);

  const previewCardRef = useRef<HTMLElement>(null);
  const pendingPreviewWrites = useRef(new Map<string, Promise<LeaderboardStoreState | null>>());

  const activeBoard = store.boards.find((board) => board.id === store.activeId) ?? store.boards[0];
  const pasteDraft = pasteDrafts.get(activeBoard.id) ?? emptyPasteDraft;
  const { text: pasteText, format: pasteNumberFormat, open: pasteOpen } = pasteDraft;
  const numericDrafts = useRankingNumberDrafts(store.boards);
  const invalidNumber = numericDrafts.invalidFor(activeBoard.id);
  const numberInputProps = { board: activeBoard, editor: numericDrafts, onCommit: commitNumber,
    rowExists: (boardId: string, rowId: string) => loadLeaderboardStore(example, "").boards
      .some(board => board.id === boardId && board.dataset.models.some(row => row.rowId === rowId)) };
  const dataset = pendingDrafts.get(activeBoard.id)?.dataset ?? activeBoard.dataset;
  const studioPreview = activeBoard.dataset.studioPreview;
  const previewTab = studioPreview?.view ?? "index";
  const scoreSuffix = studioPreview?.scoreSuffix ?? "";
  const pasteScore = usePasteScoreMapping({ boardId: activeBoard.id, text: pasteText, format: pasteNumberFormat, metric: dataset.metric });
  const preserveOrder = dataset.displayOrder === "manual";
  const capsuleRows = dataset.models.flatMap((row) => row.rowId ? [{ key: row.rowId, name: row.name, provider: row.provider }] : []);
  const capsuleIndex = dataset.models.findIndex((row) => row.rowId !== undefined && row.rowId === capsule?.rowId);
  const capsuleRow = capsuleIndex < 0 ? undefined : dataset.models[capsuleIndex];
  const capsuleRowId = capsuleRow?.rowId;
  const sortDirection = dataset.sortDirection ?? "desc";
  const watermarkPosition = activeBoard.watermarkPosition ?? "right";
  const generationArrow = activeBoard.generationArrow ?? disabledGenerationArrow;
  const watermarkOptions = { showWatermark, watermarkText, watermarkPosition };
  const customColors = activeBoard.customColors;

  const { colors: modelColors, error: modelColorsError } = useModelColors();
  const customEfforts = collectCustomEfforts(dataset.models);
  const visibleHighlights = highlightNames.filter(name => dataset.models.some(row => !row.hidden && row.name === name));
  const coloredRows = dataset.models.map((model, index) => ({
    ...model,
    color: model.customColor ?? resolveModelColor(
      { ...model, cardColor: modelColorOverride(model, modelColors) },
      index, paletteMode, {}, customColors, visibleHighlights, theme === "dark",
    ),
  }));
  const compareScores = (a: RankedModel, b: RankedModel) => sortDirection === "asc" ? a.score - b.score : b.score - a.score;
  const visibleRows = coloredRows.filter(row => !row.hidden);
  const hiddenCount = coloredRows.length - visibleRows.length;
  const blank = dataset.models.length === 0;
  const orderedRows = publicationRows(coloredRows, dataset, "visible", "all");
  const displayModels = publicationRows(coloredRows, dataset, "visible", String(topN));
  const compareLeftKey = `${activeBoard.id}-left`;
  const compareRightKey = `${activeBoard.id}-right`;
  const compareLeft = rankingQuery.get(compareLeftKey);
  const compareRight = rankingQuery.get(compareRightKey);
  const compareLeftIndex = compareLeft === null ? 0 : displayModels.findIndex(row => row.rowId === compareLeft);
  const compareRightIndex = compareRight === null ? 1 : displayModels.findIndex(row => row.rowId === compareRight);
  const publicationSourceRows = previewTab === "compare"
    ? displayModels.filter((_, index) => index === compareLeftIndex || index === compareRightIndex)
    : displayModels;
  const arrowEndpoints = generationArrow.enabled && generationArrow.from && generationArrow.to
    ? { from: generationArrow.from, to: generationArrow.to }
    : undefined;
  const arrowEndpointsVisible = arrowEndpoints && displayModels.some(({ rowId }) => rowId === arrowEndpoints.from) &&
    displayModels.some(({ rowId }) => rowId === arrowEndpoints.to);
  const costed = knownCostModels(displayModels);
  const visibleCostCount = previewTab === "cost" ? visibleCostModels(costed, xScaleMode).length : 0;
  const costLabel = dataset.costLabel ?? "每任务成本（USD）";
  const highlightSummary = visibleHighlights.length ? `高亮 ${visibleHighlights.join(" / ")}` : "";
  const subtitle = previewTab === "cost"
    ? formatStudioSubtitle(dataset, visibleCostCount, [`${visibleCostCount} 项`, costLabel], highlightSummary)
    : formatStudioSubtitle(dataset, displayModels.length, [
      dataset.metric,
      previewTab === "index" ? `共 ${displayModels.length} 项` : "",
      previewTab === "index" ? highlightSummary : "",
    ], highlightSummary);
  const cardSubtitle = showSubtitle && subtitle
    ? <p id="studio-card-subtitle" className={styles.scoreCaption}>{subtitle}</p>
    : null;
  const rankingProps = { models: displayModels, metric: dataset.metric, sortDirection, formatLabel: formatStudioScore, customColors, dark: theme === "dark", highlightNames: visibleHighlights };
  const labelMode = labelPreference ?? (costed.length <= 12 ? "all" : "frontier");
  const activeProviders = [...new Set(dataset.models.map((model) => model.provider.trim()).filter(Boolean))];
  const batchDrag = useRankingDrag(moveInputRows);

  const themeBg = THEME_OPTIONS.find((item) => item.id === theme)?.bg ?? "#ffffff";
  const parsedRefValue = refValueInput.trim() === "" ? null : Number(refValueInput.trim());
  const activeRefLine =
    parsedRefValue !== null && Number.isFinite(parsedRefValue)
      ? { value: parsedRefValue, label: refLabel.trim() || "参考线" }
      : null;

  async function updateStore(updater: (previous: LeaderboardStoreState) => LeaderboardStoreState) {
    try {
      const next = await updateLeaderboardStore(example, updater);
      setError("");
      return next;
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
      return null;
    }
  }

  const undo = useRankingUndo(activeBoard.id, updateStore);

  function saveStudioPreview(patch: Partial<StudioPreview>) {
    const boardId = activeBoard.id;
    const pending = updateStore(previous => updateBoardStudioPreview(previous, boardId, patch, new Date().toISOString()));
    pendingPreviewWrites.current.set(boardId, pending);
    void pending.then(() => {
      if (pendingPreviewWrites.current.get(boardId) === pending) pendingPreviewWrites.current.delete(boardId);
    });
  }

  function setPreviewTab(view: StudioPreviewView) {
    saveStudioPreview({ view });
  }

  function updateGenerationArrow(patch: Partial<GenerationArrow>) {
    return updateStore((previous) => updateBoardGenerationArrow(previous, activeBoard.id, patch, new Date().toISOString()));
  }

  function stageDataset(boardId: string, draft: PendingRankingDraft | null) {
    const next = new Map(pendingDraftsRef.current);
    if (draft) next.set(boardId, draft);
    else next.delete(boardId);
    pendingDraftsRef.current = next;
    setPendingDrafts(next);
  }

  async function commitDataset(draft: PendingRankingDraft) {
    stageDataset(draft.boardId, draft);
    let beforeWrite: RankingDataset | undefined;
    const saved = await updateStore((previous) => {
      if (pendingDraftsRef.current.get(draft.boardId) !== draft) return previous;
      const target = previous.boards.find((board) => board.id === draft.boardId);
      if (!target) throw new Error("编辑的榜单已删除，可先下载未保存稿。");
      const next = mergeLeaderboardDataset(draft.base, draft.dataset, target.dataset);
      beforeWrite = target.dataset;
      return updateBoardDataset(previous, draft.boardId, next, new Date().toISOString());
    });
    if (!saved || beforeWrite === undefined) return false;
    if (pendingDraftsRef.current.get(draft.boardId) === draft) stageDataset(draft.boardId, null);
    const written = saved.boards.find(board => board.id === draft.boardId);
    if (!written) throw new Error("保存结果中缺少已编辑的榜单。");
    undo.record(draft.boardId, { before: beforeWrite, after: written.dataset });
    return true;
  }

  function patchDataset(patch: Partial<RankingDataset>) {
    const previous = pendingDraftsRef.current.get(activeBoard.id);
    return commitDataset({
      boardId: activeBoard.id,
      base: previous?.base ?? dataset,
      dataset: { ...(previous?.dataset ?? dataset), ...patch },
      customColors,
    });
  }

  function updateSubtitlePart(position: StudioSubtitlePosition, part: NonNullable<StudioSubtitle[StudioSubtitlePosition]>) {
    patchDataset({ studioSubtitle: { ...dataset.studioSubtitle, [position]: part } });
  }

  function openSubtitleEditor() {
    drawer.expand();
    setInspectorTab("data");
    requestAnimationFrame(() => document.getElementById("studio-subtitle-primary-preset")?.focus());
  }

  function formatStudioScore(value: number): string {
    const base = dataset.metric === "分钟 / 任务" ? value.toFixed(1) : formatScore(value);
    return scoreSuffix ? `${base}${scoreSuffix}` : base;
  }

  function formatStudioScoreDifference(value: number): string {
    return scoreSuffix === "%" ? `${formatScore(value)} 个百分点` : formatStudioScore(value);
  }

  function updateModel(index: number, patch: Partial<RankedModel>) {
    const rows = (pendingDraftsRef.current.get(activeBoard.id)?.dataset ?? dataset).models;
    const nextModels = rows.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
    patchDataset({ models: nextModels });
  }

  function updateModelVisibility(index: number, hidden: boolean) {
    undo.breakGroup();
    updateModel(index, { hidden: hidden ? true : undefined });
  }

  function showAllModels() {
    const rows = (pendingDraftsRef.current.get(activeBoard.id)?.dataset ?? dataset).models;
    undo.breakGroup();
    patchDataset({ models: rows.map(row => row.hidden ? { ...row, hidden: undefined } : row) });
  }

  function updateCapsuleRow(rowId: string, patch: Partial<RankedModel>) {
    const rows = (pendingDraftsRef.current.get(activeBoard.id)?.dataset ?? dataset).models;
    if (!rows.some(row => row.rowId === rowId)) return;
    patchDataset({ models: rows.map(row => row.rowId === rowId ? preserveMeasurement(row, { ...row, ...patch }, dataset) : row) });
  }

  function commitNumber(rowId: string, field: RankingNumberField, value: number | null) {
    if (field === "cost") updateCapsuleRow(rowId, { cost: value });
    else if (value !== null) updateCapsuleRow(rowId, { score: value });
  }

  function moveRows(rows: readonly RankedModel[], from: string, to: string) {
    const next = moveRankingRow(rows, rows.findIndex(row => row.rowId === from), rows.findIndex(row => row.rowId === to));
    if (next) void patchDataset({ models: next, displayOrder: "manual" });
  }

  function moveInputRows(from: string, to: string) {
    const current = pendingDraftsRef.current.get(activeBoard.id)?.dataset ?? dataset;
    moveRows(current.models, from, to);
  }

  function movePreviewRows(from: string, to: string) {
    const current = pendingDraftsRef.current.get(activeBoard.id)?.dataset ?? dataset;
    moveRows(current.displayOrder === "manual" ? current.models : [...current.models].sort(compareScores), from, to);
  }

  function moveAdjacentInputRow(rowId: string, offset: -1 | 1) {
    const current = pendingDraftsRef.current.get(activeBoard.id)?.dataset ?? dataset;
    const index = current.models.findIndex(row => row.rowId === rowId);
    const adjacent = index < 0 ? undefined : current.models[index + offset]?.rowId;
    if (adjacent) moveRows(current.models, rowId, adjacent);
  }

  function toggleHighlight(modelName: string) {
    setHighlightNames((previous) =>
      previous.includes(modelName)
        ? previous.filter((item) => item !== modelName)
        : [...previous, modelName],
    );
  }

  function setMeanReferenceLine() {
    if (!visibleRows.length) return;
    const avg = visibleRows.reduce((sum, item) => sum + item.score, 0) / visibleRows.length;
    setRefValueInput(avg.toFixed(1));
    setRefLabel("全榜均值");
  }

  function addModelRow() {
    setInspectorTab("data");
    setNewRowBoardId(activeBoard.id);
  }

  function commitNewModel(row: RankedModel) {
    const current = pendingDraftsRef.current.get(activeBoard.id)?.dataset ?? dataset;
    undo.breakGroup();
    setNewRowBoardId(null);
    void patchDataset({ models: [...current.models, row] });
  }

  function addPresetModel(model: ModelPreset, score: number) {
    const name = catalogDisplayName(model);
    const provider = catalogPublisherLabel(model);
    const current = pendingDraftsRef.current.get(activeBoard.id)?.dataset ?? dataset;
    if (hasRankingModel(current.models, { name, provider })) {
      setError(`「${name}」已在当前单榜。请修改已有分数。`);
      return;
    }
    undo.breakGroup();
    patchDataset({
      models: [...current.models, { name, provider, score, cost: null, publicApi: null, featured: true }],
    });
  }

  function removeModelRow(index: number) {
    if (dataset.models.length <= 1) {
      setError("榜单至少保留 1 条数据。");
      return;
    }
    setError("");
    patchDataset({ models: dataset.models.filter((_, idx) => idx !== index) });
  }

  function sortModels() {
    const current = pendingDraftsRef.current.get(activeBoard.id)?.dataset ?? dataset;
    patchDataset({ models: [...current.models].sort(compareScores), displayOrder: undefined });
  }

  function updatePasteDraft(patch: Partial<RankingPasteDraft>) {
    const id = activeBoard.id;
    setPasteDrafts(previous => new Map(previous).set(id, { ...(previous.get(id) ?? emptyPasteDraft), ...patch }));
  }

  async function applyPaste(mode: "replace" | "append") {
    setError("");
    setNotice("");
    pasteError.clear();
    let errorField: PasteErrorField = "input";
    try {
      const parsed = parsePastedTable(pasteText, pasteNumberFormat, dataset.metric, pasteScore.mapping?.selected ?? null, dataset.costLabel);
      if ("scoreColumns" in parsed) {
        pasteScore.ask(parsed.scoreColumns, parsed.sourceCostLabel);
        pasteError.show("表头缺少必填列「分数」，请选择源分数列。", "score-column");
        return;
      }
      if (mode === "replace" && pasteNeedsDirection(parsed, dataset.metric) && !pasteScore.mapping?.direction) {
        if (parsed.legacyScoreColumn) pasteScore.askDirection(parsed.legacyScoreColumn, parsed.costLabel ?? null);
        errorField = "score-column-direction";
      }
      const pasted = pastedLeaderboard(dataset, parsed, mode, pasteScore.mapping?.direction ?? null);
      if (!await patchDataset(pasted)) return;
      setNotice(formatPasteReport(parsed));
      setPasteDrafts(previous => previous.get(activeBoard.id) === pasteDraft
        ? new Map(previous).set(activeBoard.id, { ...pasteDraft, text: "", open: false })
        : previous);
      pasteScore.reset();
    } catch (issue) {
      pasteError.show(issue instanceof Error ? issue.message : String(issue), errorField);
    }
  }

  async function handleCreateBlank() {
    const nextDataset = createBlankDataset(`自定义榜单 ${store.boards.length + 1}`, "综合指数");
    if (!await updateStore((previous) => createBoard(previous, nextDataset, crypto.randomUUID(), new Date().toISOString()))) return;
    setHighlightNames([]);
    setPresetOpen(false);
    setError("");
  }

  async function handleApplyPreset(preset: LeaderboardPreset) {
    const now = new Date().toISOString();
    const trajectory = preset.id === "aa-index-vs-tokens-202611";
    const nextDataset: RankingDataset = trajectory ? { ...preset.dataset, studioPreview: { view: "cost" } } : preset.dataset;
    if (!await updateStore((previous) => {
      const created = createBoard(previous, nextDataset, crypto.randomUUID(), now);
      return updateBoardCustomColors(created, created.activeId, preset.customColors, now);
    })) return;
    setReorderOpen(false);
    setConnectEfforts(trajectory);
    setStudioMode("ranking");
    setTopN(0);
    if (trajectory) {
      setXScaleMode("log");
      setLabelMode("all");
    }
    if (preset.id === "aa-time-per-task-202611") {
      setOrientation("vertical");
      setLabelPosition("top");
    }
    setHighlightNames([]);
    setPresetOpen(false);
    setError("");
  }

  async function handleLogoUpload(providerName: string, event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    try {
      const dataUrl = await fileToLogoDataUrl(file);
      setCustomLogo(providerName, dataUrl);
      setNotice(`已更新「${providerName}」的 Logo，右侧预览实时生效。`);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  async function savePreviewPng() {
    if (!previewCardRef.current || exporting || !displayModels.length) return;
    setExporting(true);
    setError("");
    try {
      await exportChartPng(previewCardRef.current, `studio-${theme}-${previewTab}.png`, themeBg);
    } catch (issue) {
      setError(`图片导出失败：${issue instanceof Error ? issue.message : String(issue)}`);
    } finally {
      setExporting(false);
    }
  }

  async function copyMarkdown() {
    if (!displayModels.length) return;
    setError("");
    try {
      await navigator.clipboard.writeText(rankingToMarkdown(dataset, displayModels));
      setCopiedMarkdown(true);
      setTimeout(() => setCopiedMarkdown(false), 2200);
    } catch (issue) {
      setCopiedMarkdown(false);
      setError(`Markdown 复制失败：${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  async function handleCopyPng() {
    if (!previewCardRef.current || exporting || !displayModels.length) return;
    setExporting(true);
    setError("");
    try {
      await copyChartPng(previewCardRef.current, themeBg);
      setCopiedPng(true);
      setTimeout(() => setCopiedPng(false), 2200);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setExporting(false);
    }
  }

  function exportCsv() {
    if (!displayModels.length) return;
    const header = ["模型", "厂商", ...exportedRankingMetrics(dataset.metric, dataset.costLabel ?? "成本(USD)", sortDirection),
      "公开API", "端点", "服务档位", "每任务耗时（分钟）"];
    const csvRows = displayModels.map((m) => [
      `"${m.name.replace(/"/g, '""')}"`,
      `"${m.provider.replace(/"/g, '""')}"`,
      String(m.score),
      m.cost === null ? "" : String(m.cost),
      m.publicApi === null ? "" : String(m.publicApi),
      csvCell(m.endpoint ?? ""), csvCell(m.serviceTier ?? ""), String(m.taskMinutes ?? ""),
    ].join(","));
    const csv = `\uFEFF${header.map(csvCell).join(",")}\n${csvRows.join("\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${dataset.title.slice(0, 24) || "leaderboard"}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportJson() {
    const boardId = activeBoard.id;
    const pending = pendingPreviewWrites.current.get(boardId);
    if (pending && !await pending) return;
    const board = loadLeaderboardStore(example, "").boards.find(item => item.id === boardId);
    if (!board) {
      setError("要导出的榜单已删除。");
      return;
    }
    const slug = dataset.title.replace(/[^\w\u4e00-\u9fa5-]+/g, "-").slice(0, 32) || "leaderboard";
    downloadJson(serializeLeaderboardBackup({ ...dataset, studioPreview: board.dataset.studioPreview }, customColors), `${slug}.json`);
  }

  const modeSwitch = (
    <div className={styles.studioModeSwitch} role="tablist" aria-label="自定义工作台模式">
      <button
        type="button"
        role="tab"
        id="studio-mode-ranking"
        className={`${styles.tabBtn} ${motion.interactivePill}`}
        aria-selected={studioMode === "ranking"}
        onClick={() => setStudioMode("ranking")}
      >
        单榜排榜
      </button>
      <button
        type="button"
        role="tab"
        id="studio-mode-matrix"
        className={`${styles.tabBtn} ${motion.interactivePill}`}
        aria-selected={studioMode === "matrix"}
        onClick={() => setStudioMode("matrix")}
      >
        多基准对比表
      </button>
    </div>
  );

  return (
    <main className={`${styles.workspace} ${styles.studioWorkspace}`} lang="zh-CN">
      <WorkspaceHeader
        current="studio"
        actions={
          <>
            <button id="studio-preset-btn" type="button" onClick={() => setPresetOpen(true)}>
              <LayoutGrid size={15} /> 预设模板 / 新建
            </button>
            <button id="studio-provider-lib" type="button" onClick={() => setProviderLibOpen(true)}>
              <Palette size={15} /> 厂商库
            </button>
          </>
        }
      />

      <div className={styles.studioContent}>
        {studioMode === "matrix" ? (
          <StudioMatrixMode modeSwitch={modeSwitch} split={split} initialView={entry === "poster" ? "poster" : "table"} />
        ) : (
        <>
        <div className={styles.studioTopBar}>
          <div className={styles.boardSwitcherRow}>
            <button
              type="button"
              id="studio-toggle-drawer"
              title={editorCollapsed ? "展开编辑区" : "收起编辑区"}
              aria-expanded={!editorCollapsed}
              className={styles.iconBtn}
              onClick={() => drawer.toggle(previewCardRef)}
            >
              {editorCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
              <span className={styles.mobileDrawerLabel}>{editorCollapsed ? "编辑" : "预览"}</span>
            </button>
            {modeSwitch}
            <select
              id="studio-board-select"
              aria-label="选择正在编辑的榜单"
              className={styles.boardSelect}
              value={activeBoard.id}
              onChange={(event) => {
                const boardId = event.target.value;
                pasteScore.reset();
                pasteError.clear();
                void updateStore((previous) => ({ ...previous, activeId: boardId }));
                setHighlightNames([]);
              }}
            >
              {store.boards.map((board) => (
                <option key={board.id} value={board.id}>
                  {board.dataset.title}（{board.dataset.models.length} 项）
                </option>
              ))}
            </select>
            <button
              type="button"
              id="studio-undo"
              className={styles.chipBtn}
              disabled={!undo.count || pendingDrafts.has(activeBoard.id)}
              onClick={undo.undo}
              title="撤销上一步数据修改"
            >
              <Undo2 size={13} /> 撤销{undo.count > 0 ? ` (${undo.count})` : ""}
            </button>
            <button
              type="button"
              id="studio-revert-all"
              className={styles.chipBtn}
              disabled={!undo.canRevert || pendingDrafts.has(activeBoard.id)}
              onClick={undo.revertAll}
              title="还原本标签页对当前榜单的全部数据修改"
            >
              <RotateCcw size={13} /> 一键还原
            </button>
            <button
              type="button"
              id="studio-duplicate-board"
              className={styles.chipBtn}
              onClick={() => updateStore((previous) => duplicateBoard(previous, activeBoard.id, crypto.randomUUID(), new Date().toISOString()))}
            >
              <Copy size={13} /> 复制
            </button>
            {store.boards.length > 1 ? (
              <button
                type="button"
                id="studio-delete-board"
                className={`${styles.chipBtn} ${styles.dangerBtn}`}
                onClick={() => updateStore((previous) => deleteBoard(previous, activeBoard.id, example, new Date().toISOString()))}
              >
                <Trash2 size={13} /> 删除
              </button>
            ) : (
              <button
                type="button"
                id="studio-reset-example"
                className={styles.chipBtn}
                title="新建示例榜并保留当前作品"
                onClick={() => updateStore(previous => createBoard(previous, { ...example, title: ("示例 · " + example.title).slice(0, 100) }, crypto.randomUUID(), new Date().toISOString()))}
              >
                <RotateCcw size={13} /> 恢复示例
              </button>
            )}
          </div>
          <div className={styles.toolRow}>
            <button id="studio-export-csv" type="button" className={styles.iconBtn} onClick={exportCsv} disabled={!displayModels.length || Boolean(invalidNumber)}>
              <Download size={14} /> CSV
            </button>
            <button id="studio-copy-md" aria-label="复制 Markdown" type="button" className={styles.iconBtn} onClick={copyMarkdown} disabled={!displayModels.length || Boolean(invalidNumber)}>
              {copiedMarkdown ? <Check size={14} /> : <ClipboardCopy size={14} />}
              {copiedMarkdown ? "已复制 Markdown" : "Markdown"}
            </button>
            <button id="studio-export-json" type="button" className={styles.iconBtn} title="下载完整榜单 JSON，包含全部模型、原始顺序和单榜预览设置" onClick={exportJson} disabled={Boolean(invalidNumber)}>
              <Download size={14} /> JSON
            </button>
            <button id="studio-copy-png" type="button" className={styles.iconBtn} onClick={handleCopyPng} disabled={!displayModels.length || exporting || Boolean(invalidNumber)}>
              {copiedPng ? <Check size={14} /> : <ClipboardCopy size={14} />}
              {copiedPng ? "已复制图片" : "复制图片"}
            </button>
            <button id="studio-export-png" type="button" className={styles.presetApplyBtn} onClick={savePreviewPng} disabled={!displayModels.length || exporting || Boolean(invalidNumber)}>
              <ImageDown size={14} /> {exporting ? "导出中…" : "导出 PNG"}
            </button>
          </div>
        </div>

        {store.readError && <p id="studio-storage-read-error" className={styles.error} role="alert">{store.readError}</p>}
        {invalidNumber && <p id="studio-invalid-number" className={styles.error} role="alert">
          {invalidNumber.label}尚未通过校验，请修正或取消输入后再导出。
        </p>}
        {numericDrafts.removed.map(([key, draft]) => <div key={key} data-testid="studio-removed-numeric-draft" className={styles.notice} role="status">
          <span>{draft.label}有未提交输入「{draft.text}」。此行已移除，恢复原行后可继续编辑。</span>
          <button type="button" className={styles.chipBtn} onClick={() => numericDrafts.discard(key)}>放弃此输入</button>
        </div>)}
        {error && <p id="studio-ranking-error" className={styles.error} role="alert">{error}</p>}
        {undo.conflict && <div id="studio-undo-conflict" className={styles.notice} role="alert">
          <span>另一个标签页已修改同一处数据。当前榜单已保留，可将撤销结果另存为副本。</span>
          <button type="button" id="studio-undo-save-copy" className={styles.chipBtn} onClick={undo.saveCopy}>另存撤销副本</button>
          <button type="button" id="studio-undo-keep-current" className={styles.chipBtn} onClick={undo.keepCurrent}>保留当前版本</button>
        </div>}
        {modelColorsError && <p id="studio-model-colors-error" className={styles.error} role="alert">{modelColorsError}</p>}
        {[...pendingDrafts.values()].map((pendingDraft) => (
          <div key={pendingDraft.boardId} className={styles.notice}>
            <span>「{pendingDraft.dataset.title}」有未保存的修改。</span>
            <button type="button" data-testid="studio-ranking-export-unsaved" className={styles.chipBtn}
              onClick={() => {
                const colors = store.boards.find(({ id }) => id === pendingDraft.boardId)?.customColors ?? pendingDraft.customColors;
                downloadJson(serializeLeaderboardBackup(pendingDraft.dataset, colors), "ranking-unsaved.json");
              }}>
              下载未保存稿
            </button>
            <button type="button" data-testid="studio-ranking-retry-unsaved" className={styles.chipBtn}
              onClick={() => commitDataset(pendingDraft)}>重试保存</button>
            <button type="button" data-testid="studio-ranking-discard-unsaved" className={styles.chipBtn}
              onClick={() => { stageDataset(pendingDraft.boardId, null); setError(""); }}>放弃未保存修改</button>
          </div>
        ))}
        {notice && (
          <div id="studio-ranking-notice" className={styles.notice} role="status">
            <span>{notice}</span>
            <button type="button" className={styles.chipBtn} onClick={() => setNotice("")}>知道了</button>
          </div>
        )}

        <div
          className={`${styles.studioGrid} ${motion.panelSwitch} ${editorCollapsed ? styles.studioGridCollapsed : ""}`}
          style={!editorCollapsed ? ({ "--studio-left-width": `${split.width}px` } as CSSProperties) : undefined}
        >
          {!editorCollapsed && (
          <div className={`${styles.studioEditorPane} ${motion.detailReveal}`} onFocusCapture={drawer.remember}>
            <div className={styles.studioInspectorTabs} role="tablist" aria-label="编辑面板切换">
              <button type="button" role="tab" id="inspector-tab-data" className={motion.interactivePill} aria-selected={inspectorTab === "data"} onClick={() => setInspectorTab("data")}>
                1. 数据与排序
              </button>
              <button type="button" role="tab" id="inspector-tab-style" className={motion.interactivePill} aria-selected={inspectorTab === "style"} onClick={() => setInspectorTab("style")}>
                2. 样式与画布
              </button>
              <button type="button" role="tab" id="inspector-tab-axes" className={motion.interactivePill} aria-selected={inspectorTab === "axes"} onClick={() => setInspectorTab("axes")}>
                3. 坐标与标注
              </button>
            </div>

            {inspectorTab === "data" && (
              <div className={`${motion.stackedContent} ${motion.panelSwitch}`}>
                <section className={styles.editorSection}>
                  <h3>榜单元信息</h3>
                  <div className={styles.metaGrid}>
                    <label className={styles.field}>
                      榜单标题
                      <input id="studio-title-input" type="text" value={dataset.title} onChange={(e) => patchDataset({ title: e.target.value })} maxLength={100} />
                    </label>
                    <label className={styles.field}>
                      核心指标名称
                      <input id="studio-metric-input" type="text" value={dataset.metric} onChange={(e) => patchDataset({ metric: e.target.value })} maxLength={50} />
                    </label>
                    <label className={styles.field}>
                      副轴名称与单位
                      <input id="studio-cost-label-input" type="text" value={dataset.costLabel ?? ""} placeholder="如 Latency (ms) 或成本（USD）" onChange={(e) => patchDataset({ costLabel: e.target.value.trim() ? e.target.value : undefined })} maxLength={60} />
                    </label>
                    <label className={styles.field}>
                      数据来源说明
                      <input id="studio-source-input" type="text" value={dataset.source} onChange={(e) => patchDataset({ source: e.target.value })} maxLength={160} />
                    </label>
                  </div>
                </section>

                <section className={styles.editorSection}>
                  <h3>
                    <span>图卡副标题</span>
                    <button
                      type="button"
                      id="studio-reset-subtitle"
                      className={styles.chipBtn}
                      disabled={dataset.studioSubtitle === undefined}
                      onClick={() => patchDataset({ studioSubtitle: undefined })}
                    >
                      恢复默认
                    </button>
                  </h3>
                  <div className={styles.metaGrid}>
                    {(["primary", "secondary"] as const).map((position) => {
                      const part = dataset.studioSubtitle?.[position];
                      const label = position === "primary" ? "第一段" : "第二段";
                      return (
                        <div key={position}>
                          <label className={styles.field}>
                            {label}
                            <select
                              id={`studio-subtitle-${position}-preset`}
                              value={part?.preset ?? "auto"}
                              onChange={(event) => {
                                const preset = STUDIO_SUBTITLE_PRESETS.find((option) => option === event.target.value);
                                if (preset) updateSubtitlePart(position, { ...part, preset });
                              }}
                            >
                              {STUDIO_SUBTITLE_PRESETS.map((preset) => (
                                <option key={preset} value={preset}>{STUDIO_SUBTITLE_LABELS[preset]}</option>
                              ))}
                            </select>
                          </label>
                          {part?.preset === "custom" && (
                            <label className={styles.field}>
                              {label}自定义文案
                              <input
                                id={`studio-subtitle-${position}-text`}
                                type="text"
                                value={part.text ?? ""}
                                placeholder="可用 {n} 插入项数"
                                maxLength={STUDIO_SUBTITLE_TEXT_LIMIT}
                                onChange={(event) => updateSubtitlePart(position, { ...part, text: event.target.value })}
                              />
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className={styles.editorSection}>
                  <h3>
                    <span>批量粘贴</span>
                    <button type="button" id="studio-ranking-toggle-paste" className={styles.chipBtn} aria-expanded={pasteOpen} onClick={() => updatePasteDraft({ open: !pasteOpen })}>
                      <ClipboardPaste size={14} /> {pasteOpen ? "收起" : "展开粘贴"}
                    </button>
                  </h3>
                  {pasteOpen && (
                    <div className={`${motion.stackedContent} ${motion.detailReveal}`}>
                      <textarea
                        id="studio-paste-input"
                        className={styles.pasteBox}
                        value={pasteText}
                        aria-label="粘贴表格"
                        aria-invalid={pasteError.errorFor("input") ? true : undefined}
                        aria-describedby={pasteError.errorFor("input")}
                        onChange={(event) => { updatePasteDraft({ text: event.target.value }); pasteScore.reset(); pasteError.clear(); }}
                        placeholder={"直接粘贴表格（列顺序：名称, 厂商, 分数, 成本(可选), 公开API(可选)）"}
                      />
                      <PasteNumberFormatField id="studio-paste-number-format" value={pasteNumberFormat}
                        onChange={format => { updatePasteDraft({ format }); pasteScore.reset(); pasteError.clear(); }} />
                      {pasteError.message && <p id={pasteError.id} className={styles.error} role="alert">{pasteError.message}</p>}
                      {pasteScore.mapping && <PasteScoreMappingField id="studio-paste-score-column" mapping={pasteScore.mapping}
                        currentDirection={sortDirection} currentCostLabel={costLabel} scoreSuffix={scoreSuffix}
                        columnError={pasteError.errorFor("score-column")} directionError={pasteError.errorFor("score-column-direction")}
                        onChange={column => { pasteScore.choose(column); pasteError.clear(); }}
                        onDirection={direction => { pasteScore.chooseDirection(direction); pasteError.clear(); }} />}
                      <div className={styles.toolRow}>
                        <button type="button" id="studio-ranking-paste-replace" className={styles.chipBtn} onClick={() => applyPaste("replace")}>覆盖列表</button>
                        <button type="button" id="studio-ranking-paste-append" className={styles.chipBtn} onClick={() => applyPaste("append")}>追加到末尾</button>
                      </div>
                    </div>
                  )}
                </section>

                <section className={styles.editorSection}>
                  <div className={styles.editorActionHeader}>
                    <h3>模型与排序 · {dataset.models.length} 条</h3>
                    <div className={styles.toolRow}>
                      <StudioHiddenRows id="studio-model-show-all" count={hiddenCount} onShowAll={showAllModels} />
                      <button type="button" id="studio-ranking-edit-models" className={styles.presetApplyBtn}
                        onClick={() => setCapsule({ boardId: activeBoard.id, rowId: capsuleRows[0]?.key ?? null })}>
                        编辑模型
                      </button>
                      <button type="button" id="studio-ranking-batch-table" className={styles.chipBtn} aria-expanded={batchRowsOpen}
                        onClick={() => setBatchRowsOpen(open => !open)}>
                        {batchRowsOpen ? "收起批量表格" : "打开批量表格"}
                      </button>
                      <button type="button" className={styles.chipBtn} onClick={sortModels}>
                        <ArrowDownWideNarrow size={14} /> {sortDirection === "asc" ? "按分升序" : "按分降序"}
                      </button>
                      <button type="button" id="studio-add-row" className={styles.chipBtn} onClick={addModelRow}
                        aria-expanded={newRowBoardId === activeBoard.id}
                        aria-controls={newRowBoardId === activeBoard.id ? "studio-new-row-form" : undefined}>
                        <Plus size={14} /> 添加行
                      </button>
                      <button type="button" id="studio-open-model-library" className={styles.chipBtn} onClick={() => setModelLibOpen(true)}>
                        模型库
                      </button>
                    </div>
                  </div>
                  {newRowBoardId === activeBoard.id &&
                    <NewRankingRow key={activeBoard.id} metric={dataset.metric} onAdd={commitNewModel} onCancel={() => setNewRowBoardId(null)} />}
                  {batchRowsOpen && <div className={`${styles.editorTableWrap} ${motion.detailReveal}`}>
                    <table className={styles.editorTable} data-ranking-drag-zone>
                      <thead>
                        <tr>
                          <th style={{ width: 28 }} title="点亮星标高亮主角模型">★</th>
                          <th style={{ width: 32 }} scope="col">显示</th>
                          <th style={{ width: 32 }}>色</th>
                          <th style={{ width: 185, minWidth: 175 }}>名称 / 思考档位</th>
                          <th style={{ width: "20%" }}>厂商</th>
                          <th style={{ width: "13%" }} scope="col">
                            <StudioColumnHeader id="studio-score-column-header" label="分数列名" value={dataset.metric} maxLength={50}
                              onEdit={metric => {
                                if (!metric) return "请输入分数列名。";
                                if (metric !== dataset.metric) void patchDataset({ metric });
                                return null;
                              }} />
                          </th>
                          <th style={{ width: "13%" }} scope="col">
                            <StudioColumnHeader id="studio-cost-column-header" label="成本列名" value={dataset.costLabel ?? ""}
                              placeholder={costLabel} maxLength={60} onEdit={value => {
                                const next = value || undefined;
                                if (next !== dataset.costLabel) void patchDataset({ costLabel: next });
                                return null;
                              }} />
                          </th>
                          <th style={{ width: 70 }}>序</th>
                          <th style={{ width: 36 }}>删</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.models.map((row, index) => {
                          const isStarred = highlightNames.includes(row.name);
                          return (
                            <tr key={row.rowId ?? index} data-studio-row-hidden={row.hidden || undefined} {...batchDrag.rowProps(row.rowId)}>
                              <td style={{ textAlign: "center" }}>
                                <button
                                  type="button"
                                  className={styles.starBtn}
                                  aria-pressed={isStarred}
                                  title={isStarred ? "取消主角高亮" : "设为主角高亮（其余自动降灰）"}
                                  onClick={() => toggleHighlight(row.name)}
                                >
                                  <Star size={14} fill={isStarred ? "currentColor" : "none"} />
                                </button>
                              </td>
                              <td style={{ textAlign: "center" }}>
                                <StudioRowVisibility testId={`studio-model-visibility-${index}`} name={row.name}
                                  hidden={Boolean(row.hidden)} onToggle={() => updateModelVisibility(index, !row.hidden)} />
                              </td>
                              <td>
                                <input type="color" data-testid={`studio-model-color-${index}`}
                                  aria-label={`第 ${index + 1} 行模型颜色`} value={coloredRows[index].color}
                                  style={{ width: 24, height: 24, padding: 1, cursor: "pointer" }}
                                  onChange={(event) => updateModel(index, { customColor: event.currentTarget.value })} />
                                {row.customColor !== undefined && (
                                  <button type="button" id={`studio-reset-model-color-${index}`} className={styles.chipBtn}
                                    aria-label={`重置第 ${index + 1} 行模型颜色`} onClick={() => updateModel(index, { customColor: undefined })}>
                                    <RotateCcw size={12} />
                                  </button>
                                )}
                              </td>
                              <td>
                                <ModelLabelEditor
                                  customEfforts={customEfforts}
                                  key={activeBoard.id}
                                  value={row.name}
                                  rowNumber={index + 1}
                                  nameTestId={`studio-model-name-${index}`}
                                  effortTestId={`studio-model-effort-${index}`}
                                  onCommit={(name) => updateModel(index, { name })}
                                />
                              </td>
                              <td>
                                <ProviderCapsuleField id={`studio-model-provider-${index}`}
                                  ariaLabel={`第 ${index + 1} 行厂商`}
                                  defaultValue={row.provider} maxLength={60} compact
                                  onCommit={value => {
                                    const provider = value.trim();
                                    if (provider === row.provider) return;
                                    if (row.rowId) updateCapsuleRow(row.rowId, { provider });
                                    else updateModel(index, { provider });
                                  }} />
                              </td>
                              <td>
                                <RankingNumberInput {...numberInputProps} row={row} field="score" inputId={`studio-model-score-${index}`}
                                  ariaLabel={`第 ${index + 1} 行分数`} />
                              </td>
                              <td>
                                <RankingNumberInput {...numberInputProps} row={row} field="cost" inputId={`studio-model-cost-${index}`}
                                  ariaLabel={`第 ${index + 1} 行成本`} />
                              </td>
                              <td>
                                <span style={{ display: "inline-flex", gap: 2 }}>
                                  <button type="button" className={styles.logoResetBtn} {...batchDrag.handleProps(row.rowId)}
                                    aria-label={`拖动 ${row.name}`} title={`拖动 ${row.name}`}>
                                    <GripVertical size={12} aria-hidden="true" />
                                  </button>
                                  <button type="button" className={styles.logoResetBtn} disabled={!row.rowId || index === 0}
                                    onClick={() => { if (row.rowId) moveAdjacentInputRow(row.rowId, -1); }} title="上移" aria-label={`上移 ${row.name}`}>
                                    <ArrowUp size={12} />
                                  </button>
                                  <button type="button" className={styles.logoResetBtn} disabled={!row.rowId || index === dataset.models.length - 1}
                                    onClick={() => { if (row.rowId) moveAdjacentInputRow(row.rowId, 1); }} title="下移" aria-label={`下移 ${row.name}`}>
                                    <ArrowDown size={12} />
                                  </button>
                                </span>
                              </td>
                              <td style={{ textAlign: "center" }}>
                                <button type="button" className={`${styles.chipBtn} ${styles.dangerBtn}`} onClick={() => removeModelRow(index)} aria-label={`删除 ${row.name}`}>
                                  <Trash2 size={12} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>}
                </section>
              </div>
            )}

            {inspectorTab === "style" && (
              <div className={`${motion.stackedContent} ${motion.panelSwitch}`}>
                <section className={styles.editorSection}>
                  <h3>出片主题皮肤（导出 PNG 自动匹配底色）</h3>
                  <div className={styles.themeGrid}>
                    {THEME_OPTIONS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`studio-theme-${item.id}`}
                        className={styles.themeOption}
                        aria-pressed={theme === item.id}
                        onClick={() => setTheme(item.id)}
                      >
                        <span className={styles.themeSwatch} style={{ background: item.swatch }} />
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                </section>

                <section className={styles.editorSection}>
                  <h3>图表布局与社媒画布比例</h3>
                  <div className={styles.metaGrid}>
                    <label className={styles.field}>
                      配色模式
                      <select id="studio-palette-mode" value={paletteMode} onChange={(event) => setPaletteMode(event.target.value as ColorPaletteMode)}>
                        <option value="provider">按厂商色</option>
                        <option value="distinct">高区分度多彩色板</option>
                        <option value="protagonist">主角撞色</option>
                        <option value="protagonist-brand">主角厂商或模型卡色</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      数值标签位置
                      <select id="studio-label-position" value={labelPosition} onChange={(event) => setLabelPosition(event.target.value as typeof labelPosition)}>
                        <option value="auto">自动统一</option>
                        <option value="top">全部柱顶</option>
                        <option value="inside">全部柱内</option>
                      </select>
                    </label>
                    {dataset.models.some(({ customColor }) => customColor !== undefined) && (
                      <button type="button" id="studio-reset-model-colors" className={styles.chipBtn}
                        onClick={() => patchDataset({ models: dataset.models.map(model => ({ ...model, customColor: undefined })) })}>
                        重置本榜行色
                      </button>
                    )}
                    <label className={styles.field}>
                      柱图方向
                      <select id="studio-orientation" value={orientation} onChange={(e) => setOrientation(e.target.value as "vertical" | "horizontal")}>
                        <option value="vertical">竖向柱图（AA 经典）</option>
                        <option value="horizontal">横向条形图（长名 / 小红书极佳）</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      编辑区预览宽度
                      <select id="studio-canvas-ratio" value={previewWidth} onChange={(e) => setPreviewWidth(e.target.value as PreviewWidth)}>
                        <option value="auto">自适应全宽</option>
                        <option value="960">宽（最多 960 px）</option>
                        <option value="780">中（最多 780 px）</option>
                        <option value="520">窄（最多 520 px）</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      柱体圆角（px）
                      <select value={String(barRadius)} onChange={(e) => setBarRadius(Number(e.target.value))}>
                        <option value="0">0px 直角（学术硬朗）</option>
                        <option value="4">4px（AA 原版圆角）</option>
                        <option value="8">8px（柔和胶囊）</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      辅助网格线
                      <select value={showGrid ? "on" : "off"} onChange={(e) => setShowGrid(e.target.value === "on")}>
                        <option value="on">显示虚线网格</option>
                        <option value="off">隐藏网格（更纯净）</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      底部来源栏
                      <select id="studio-export-footer" value={footerMode} onChange={(e) => setFooterMode(e.target.value as FooterMode)}>
                        <option value="export-hide">仅导出隐藏</option>
                        <option value="hidden">预览和导出都隐藏</option>
                        <option value="show">预览和导出都显示</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      水印显示
                      <select id="studio-show-watermark" value={showWatermark ? "show" : "hidden"} onChange={(e) => setShowWatermark(e.target.value === "show")}>
                        <option value="show">显示</option>
                        <option value="hidden">预览和导出都隐藏</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      整行副标题
                      <select id="studio-show-subtitle" value={showSubtitle ? "show" : "hidden"} onChange={(e) => setShowSubtitle(e.target.value === "show")}>
                        <option value="show">显示</option>
                        <option value="hidden">预览和导出都隐藏</option>
                      </select>
                    </label>
                  </div>
                </section>

                <section className={styles.editorSection}>
                  <h3>代际箭头</h3>
                  <label className={styles.field}>
                    显示代际箭头
                    <select id="studio-generation-arrow-enabled" value={generationArrow.enabled ? "on" : "off"}
                      onChange={(event) => updateGenerationArrow({ enabled: event.currentTarget.value === "on" })}>
                      <option value="off">关闭</option>
                      <option value="on">开启</option>
                    </select>
                  </label>
                  <div className={styles.metaGrid}>
                    {([
                      ["from", "FROM 旧版", generationArrow.to],
                      ["to", "TO 新版", generationArrow.from],
                    ] as const).map(([endpoint, label, other]) => (
                      <label key={endpoint} className={styles.field}>
                        {label}
                        <select id={`studio-generation-arrow-${endpoint}`} value={generationArrow[endpoint]}
                          onChange={(event) => updateGenerationArrow({ [endpoint]: event.currentTarget.value })}>
                          <option value="">选择模型行</option>
                          {dataset.models.map((model, index) => model.rowId && (
                            <option key={model.rowId} value={model.rowId} disabled={model.rowId === other}>
                              {index + 1}. {model.name} · {model.provider} · {formatStudioScore(model.score)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  {arrowEndpoints && !arrowEndpointsVisible && (
                    <p data-testid="studio-generation-arrow-filtered">当前显示范围未包含两端模型，箭头已隐藏。</p>
                  )}
                </section>

                <section className={styles.editorSection}>
                  <h3>数值单位后缀与自定义水印</h3>
                  <div className={styles.metaGrid}>
                    <label className={styles.field}>
                      数值显示后缀
                      <select id="studio-score-suffix" value={scoreSuffix} onChange={event => saveStudioPreview({ scoreSuffix: (event.target.value as StudioScoreSuffix) || undefined })}>
                        <option value="">无后缀（如 65）</option>
                        <option value="%">百分比（如 96.4%）</option>
                        <option value=" 分">分（如 94 分）</option>
                        <option value=" Elo">Elo（如 1,527 Elo）</option>
                        <option value=" tok/s">速度（如 2,450 tok/s）</option>
                        <option value=" ms">延迟（如 120 ms）</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      水印文字
                      <input
                        id="studio-watermark-input"
                        type="text"
                        value={watermarkText}
                        onChange={(e) => setWatermarkText(e.target.value)}
                        placeholder="WildBench-AA"
                        maxLength={40}
                      />
                    </label>
                    <label className={styles.field}>
                      水印位置
                      <select id="studio-watermark-position" value={watermarkPosition} onChange={(event) => {
                        const position = event.currentTarget.value as WatermarkPosition;
                        updateStore((previous) => updateBoardWatermarkPosition(previous, activeBoard.id, position, new Date().toISOString()));
                      }}>
                        <option value="left">顶部左侧</option>
                        <option value="center">顶部居中</option>
                        <option value="right">顶部右侧</option>
                      </select>
                      <small>按图表内容宽度对齐，导出画布留白不计入。</small>
                    </label>
                  </div>
                </section>
              </div>
            )}

            {inspectorTab === "axes" && (
              <div className={`${motion.stackedContent} ${motion.panelSwitch}`}>
                <section className={styles.editorSection}>
                  <h3>
                    <span>参考线 / 及格线 / 均值线</span>
                    <button type="button" id="studio-ref-mean" className={styles.chipBtn} onClick={setMeanReferenceLine}>
                      一键设为均值
                    </button>
                  </h3>
                  <div className={styles.metaGrid}>
                    <label className={styles.field}>
                      参考线数值（留空关闭）
                      <input
                        id="studio-ref-value"
                        type="text"
                        value={refValueInput}
                        onChange={(e) => setRefValueInput(e.target.value)}
                        placeholder="如 60 或 1500"
                      />
                    </label>
                    <label className={styles.field}>
                      参考线标注文字
                      <input
                        id="studio-ref-label"
                        type="text"
                        value={refLabel}
                        onChange={(e) => setRefLabel(e.target.value)}
                        placeholder="如 人类基线 / 行业均值"
                      />
                    </label>
                  </div>
                </section>

                <section className={styles.editorSection}>
                  <h3>散点图 X / Y 坐标轴与标签</h3>
                  <div className={styles.studioAxisRow}>
                    <label className={styles.field}>
                      X 轴尺度
                      <select value={xScaleMode} onChange={(event) => setXScaleMode(event.target.value as "log" | "linear")}>
                        <option value="log">对数（Log）</option>
                        <option value="linear">线性（Linear）</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      Y 轴基线
                      <select value={yBaselineMode} onChange={(event) => setYBaselineMode(event.target.value as "auto" | "zero")}>
                        <option value="auto">智能基线</option>
                        <option value="zero">从 0 开始</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      散点标签
                      <select value={labelMode} onChange={(event) => setLabelMode(event.target.value as ScatterLabelMode)}>
                        <option value="none">纯点图</option>
                        <option value="frontier">仅帕累托前沿</option>
                        <option value="all">全部标注</option>
                      </select>
                    </label>
                  </div>
                </section>

                {activeProviders.length > 0 && (
                  <section className={styles.editorSection}>
                    <h3>
                      <span>当前榜单厂商配色与 Logo</span>
                      <button type="button" className={styles.chipBtn} onClick={() => setProviderLibOpen(true)}>
                        <Palette size={13} /> 打开 189 家厂商库
                      </button>
                    </h3>
                    <div className={styles.colorSwatches}>
                      {activeProviders.map((provider) => {
                        const brand = providerBrand(provider);
                        const resolvedColor = customColors[provider] ?? brand.color;
                        const hasCustomLogo = Boolean(getCustomLogo(provider));
                        return (
                          <div key={provider} className={styles.colorChip}>
                            <input
                              type="color"
                              aria-label={`${provider} 配色`}
                              value={resolvedColor}
                              onChange={(event) => {
                                const color = event.target.value;
                                void updateStore((previous) => {
                                  const target = previous.boards.find((board) => board.id === activeBoard.id);
                                  if (!target) throw new Error("要设置配色的榜单已删除。");
                                  return updateBoardCustomColors(previous, target.id, { ...target.customColors, [provider]: color }, new Date().toISOString());
                                });
                              }}
                            />
                            {brand.logo && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img src={brand.logo} alt="" width={16} height={16} className={styles.logoPreview} />
                            )}
                            <span>{provider}</span>
                            <label className={styles.logoUploadBtn}>
                              <ImagePlus size={12} />
                              <span>{hasCustomLogo ? "更换" : "传 Logo"}</span>
                              <input
                                type="file"
                                accept="image/png,image/svg+xml,image/jpeg,image/webp"
                                onChange={(event) => void handleLogoUpload(provider, event)}
                                hidden
                              />
                            </label>
                            {hasCustomLogo && (
                              <button type="button" className={styles.logoResetBtn} onClick={() => removeCustomLogo(provider)}>
                                ×
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
          )}

          {!editorCollapsed && (
            <div
              id="studio-split-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整左右分区宽度（双击恢复默认）"
              aria-valuenow={split.width}
              aria-valuemin={MIN_SPLIT_WIDTH}
              aria-valuemax={MAX_SPLIT_WIDTH}
              tabIndex={0}
              className={styles.studioResizer}
              data-dragging={split.isDragging}
              title="左右拖动调节编辑区宽度，双击恢复默认"
              onPointerDown={split.handlePointerDown}
              onDoubleClick={split.handleDoubleClick}
              onKeyDown={split.handleKeyDown}
            />
          )}
          <div className={styles.studioPreviewPane}>
            <div className={styles.canvasFrame} style={previewWidth === "auto" ? undefined : { maxWidth: Number(previewWidth) }}>
              <section id="studio-ranking-preview" ref={previewCardRef} tabIndex={-1} className={styles.aaCard} data-theme={theme} aria-label="实时预览图卡">
                <div className={styles.previewHeader} data-export-exclude="true">
                  <div className={styles.aaCardTabs} role="tablist" aria-label="单榜图表类型" onKeyDown={navigateChartTabs}>
                    <button type="button" role="tab" id="studio-tab-index" className={`${styles.tabBtn} ${motion.interactivePill}`} tabIndex={previewTab === "index" ? 0 : -1} aria-selected={previewTab === "index"} onClick={() => setPreviewTab("index")}>
                      {orientation === "horizontal" ? "横向条形榜" : "排名柱图"}
                    </button>
                    <button type="button" role="tab" id="studio-tab-cost" className={`${styles.tabBtn} ${motion.interactivePill}`} tabIndex={previewTab === "cost" ? 0 : -1} aria-selected={previewTab === "cost"} onClick={() => setPreviewTab("cost")}>
                      成本前沿散点
                    </button>
                    <button type="button" role="tab" id="studio-tab-compare" className={`${styles.tabBtn} ${motion.interactivePill}`} tabIndex={previewTab === "compare" ? 0 : -1} aria-selected={previewTab === "compare"} onClick={() => setPreviewTab("compare")}>
                      双模型 PK
                    </button>
                    {([
                      ["quadrant", "性价比四象限"], ["lollipop", "棒棒糖排名"], ["provider", "厂商汇总"], ["provider-distribution", "厂商得分点阵"], ["multi", "多模型对比"],
                      ["ci", "CI 误差棒"], ["tier", "S/A/B/C 梯队榜"], ["podium", "Top-3 领奖台"], ["gap", "距榜首差距"], ["dot", "极简圆点榜"],
                      ["distribution", "得分分布"], ["budget", "预算覆盖"],
                    ] as const).map(([id, label]) => <button key={id} type="button" role="tab" id={`studio-tab-${id}`} className={`${styles.tabBtn} ${motion.interactivePill}`} tabIndex={previewTab === id ? 0 : -1} aria-selected={previewTab === id} onClick={() => setPreviewTab(id)}>{label}</button>)}
                  </div>
                  <div className={styles.previewControls}>
                    <select id="studio-sort-dir" aria-label="分数排名方向" className={styles.boardSelect} value={sortDirection}
                      onChange={event => { void patchDataset({ sortDirection: event.target.value === "asc" ? "asc" : "desc" }); }}>
                      <option value="desc">越高越好（降序）</option>
                      <option value="asc">越低越好（升序）</option>
                    </select>
                    <button type="button" id="studio-ranking-reorder" className={styles.chipBtn} aria-expanded={reorderOpen}
                      aria-controls="studio-ranking-reorder-list" disabled={visibleRows.length < 2} data-export-exclude="true"
                      title="拖动柱条或列表手柄可以调整显示顺序"
                      onClick={() => setReorderOpen(open => !open)}>
                      <GripVertical size={14} aria-hidden="true" /> {preserveOrder ? "手动顺序" : "拖动排序"}
                    </button>
                    {preserveOrder && <button type="button" id="studio-ranking-auto-order" className={styles.chipBtn} data-export-exclude="true"
                      onClick={() => { void patchDataset({ displayOrder: undefined }); }}>恢复分数排序</button>}
                    <select id="studio-top-n" aria-label="Top-N 快速切片" className={styles.boardSelect}
                      value={topN} onChange={event => setTopN(Number(event.target.value))}>
                      <option value={0}>显示全部</option>
                      {[5, 10, 15, 20].map(n => <option key={n} value={n}>Top {n} · {publicationOrderLabel(dataset)}</option>)}
                    </select>
                    <button
                      type="button"
                      id="studio-quick-watermark"
                      className={styles.chipBtn}
                      aria-pressed={showWatermark}
                      title="切换水印显示（预览与导出同步）"
                      onClick={() => setShowWatermark(v => !v)}
                    >
                      {showWatermark ? "水印：显" : "水印：隐"}
                    </button>
                    <button
                      type="button"
                      id="studio-quick-subtitle"
                      className={styles.chipBtn}
                      aria-pressed={showSubtitle}
                      title="点击切换副标题显示/隐藏（预览与导出同步）"
                      onClick={() => setShowSubtitle(v => !v)}
                    >
                      {showSubtitle ? "副标题：显" : "副标题：隐"}
                    </button>
                    {previewTab !== "compare" && (
                      <button type="button" id="studio-edit-subtitle" className={styles.chipBtn} onClick={openSubtitleEditor}>
                        编辑副标题
                      </button>
                    )}
                    <button
                      type="button"
                      id="studio-quick-footer"
                      className={styles.chipBtn}
                      title="点击循环切换底部来源栏：仅导出隐藏 → 全部隐藏 → 全部显示"
                      onClick={() => setFooterMode(m => m === "export-hide" ? "hidden" : m === "hidden" ? "show" : "export-hide")}
                    >
                      {footerMode === "export-hide" ? "来源：仅导出隐" : footerMode === "hidden" ? "来源：全隐" : "来源：全显"}
                    </button>
                    {highlightNames.length > 0 && (
                      <button type="button" className={styles.chipBtn} onClick={() => setHighlightNames([])}>
                        已高亮 {highlightNames.length} 个主角 · 清除高亮 ×
                      </button>
                    )}
                  </div>
                </div>
                {reorderOpen && <RankingReorderList id="studio-ranking-reorder-list" models={orderedRows} onMove={movePreviewRows} />}

                {visibleRows.length === 0 ? <div id="studio-ranking-empty" className={styles.chartBody}>
                  {blank ? <div className={styles.cardHeader}>
                    <div className={styles.cardTitleGroup}>
                      <h2 className={styles.scoreTitle}><span aria-hidden="true" />{dataset.title}</h2>
                      <p className={styles.scoreCaption}>录入或粘贴模型后即可预览和导出。双模型 PK 需要至少两项。</p>
                      <div className={styles.toolRow}>
                        <button type="button" id="studio-empty-add-row" className={styles.presetApplyBtn} onClick={() => {
                          drawer.expand();
                          addModelRow();
                        }}><Plus size={14} /> 添加第一条模型</button>
                        <button type="button" id="studio-empty-paste" className={styles.chipBtn} onClick={() => {
                          drawer.expand();
                          setInspectorTab("data");
                          updatePasteDraft({ open: true });
                          requestAnimationFrame(() => document.getElementById("studio-paste-input")?.focus());
                        }}><ClipboardPaste size={14} /> 批量粘贴</button>
                      </div>
                    </div>
                  </div> : <p className={styles.empty}>暂无可见模型</p>}
                </div> : <>
                {previewTab !== "index" && previewTab !== "cost" && previewTab !== "compare" && <div key={previewTab} className={motion.panelSwitch}>
                  <div className={styles.cardHeader}><div key={activeBoard.id} className={`${styles.cardTitleGroup} ${motion.gridSwitch}`}><h2 className={styles.scoreTitle}><span aria-hidden="true" />{dataset.title}</h2>{cardSubtitle}</div></div>
                  <div className={styles.chartBody}>
                    <ChartSubBar styleOptions={watermarkOptions} />
                    {previewTab === "tier" && <TierListRankingView {...rankingProps} models={displayModels} />}
                    {previewTab === "podium" && <PodiumLeaderboardView {...rankingProps} models={displayModels} />}
                    {previewTab === "gap" && <GapToLeaderRankingView key={activeBoard.id} {...rankingProps} models={displayModels} />}
                    {previewTab === "dot" && <ClevelandDotRankingView {...rankingProps} models={displayModels} referenceLine={activeRefLine} />}
                    {previewTab === "ci" && <SingleCiWhiskerView models={displayModels} metric={dataset.metric} sortDirection={sortDirection} formatLabel={formatStudioScore} customColors={customColors} dark={theme === "dark"} highlightNames={visibleHighlights} />}
                    {previewTab === "quadrant" && <SingleQuadrantMatrixView sortDirection={sortDirection} models={displayModels} metric={dataset.metric} costLabel={dataset.costLabel ?? "每任务成本（USD）"} formatLabel={formatStudioScore} customColors={customColors} dark={theme === "dark"} />}
                    {previewTab === "distribution" && <StudioScoreDistribution models={displayModels} metric={dataset.metric} scoreUnit={scoreSuffix.trim()} sortDirection={sortDirection} dark={theme === "dark"} />}
                    {previewTab === "budget" && <StudioBudgetCoverage key={activeBoard.id} budgetLimit={studioPreview?.budgetLimit} onBudgetChange={budgetLimit => saveStudioPreview({ budgetLimit })} models={displayModels} costLabel={dataset.costLabel ?? "每任务成本（USD）"} dark={theme === "dark"} />}
                    {previewTab === "lollipop" && <LollipopRankingChart models={displayModels} metric={dataset.metric} formatLabel={formatStudioScore} dark={theme === "dark"} highlightNames={visibleHighlights} referenceLine={activeRefLine ?? null} />}
                    {previewTab === "provider" && <ProviderAggregateView sortDirection={sortDirection} models={displayModels} metric={dataset.metric} costLabel={dataset.costLabel} formatLabel={formatStudioScore} customColors={customColors} dark={theme === "dark"} />}
                    {previewTab === "provider-distribution" && <StudioProviderDistribution key={activeBoard.id} models={displayModels}
                      metric={dataset.metric} sortDirection={sortDirection} scoreSuffix={scoreSuffix} dark={theme === "dark"} />}
                    {previewTab === "multi" && <MultiModelCompareView key={activeBoard.id} sortDirection={sortDirection} models={displayModels} metric={dataset.metric} costLabel={dataset.costLabel ?? "每任务成本（USD）"} formatLabel={formatStudioScore} dark={theme === "dark"} />}
                  </div>
                </div>}

                {previewTab === "index" && (
                  <div className={motion.panelSwitch}>
                    <div className={styles.cardHeader}>
                      <div key={activeBoard.id} className={`${styles.cardTitleGroup} ${motion.gridSwitch}`}>
                        <h2 className={styles.scoreTitle}><span aria-hidden="true" />{dataset.title}</h2>
                        {cardSubtitle}
                        <p id="studio-metric-direction" className={styles.scoreCaption}>{metricDirectionCaption(dataset)}</p>
                      </div>
                    </div>
                    <div className={styles.chartBody}>
                      <ScoreChart
                        models={displayModels}
                        metric={dataset.metric}
                        selectedProvider={null}
                        plotId="studio-score-plot"
                        onMoveModel={displayModels.length > 1 ? movePreviewRows : undefined}
                        formatLabel={formatStudioScore}
                        customColors={customColors}
                        legend={displayModels.some((model) => model.publicApi === false) && (
                          <p className={`${styles.patternKey} ${styles.scoreKey}`}><span /> 无公开 API</p>
                        )}
                        styleOptions={{
                          orientation,
                          labelPosition,
                          barRadius,
                          dark: theme === "dark",
                          showGrid,
                          ...watermarkOptions,
                          referenceLine: activeRefLine,
                          highlightNames: visibleHighlights,
                          generationArrow: arrowEndpoints,
                        }}
                      />
                    </div>
                  </div>
                )}

                {previewTab === "cost" && (
                  <div className={motion.panelSwitch}>
                    <div className={styles.cardHeader}>
                      <div key={activeBoard.id} className={`${styles.cardTitleGroup} ${motion.gridSwitch}`}>
                        <h2 className={styles.scoreTitle}><span aria-hidden="true" />{dataset.metric} vs. {costLabel}</h2>
                        {cardSubtitle}
                      </div>
                    </div>
                    <div className={styles.chartBody}>
                      <CostChart
                        sortDirection={sortDirection}
                        models={costed}
                        metric={dataset.metric}
                        selectedProvider={null}
                        labelMode={labelMode}
                        onLabelModeChange={setLabelMode}
                        connectEfforts={connectEfforts} onConnectEffortsChange={setConnectEfforts}
                        customColors={customColors}
                        costLabel={dataset.costLabel}
                        xScaleMode={xScaleMode}
                        yBaselineMode={yBaselineMode}
                        dark={theme === "dark"}
                        styleOptions={watermarkOptions}
                      />
                    </div>
                  </div>
                )}

                {previewTab === "compare" && (
                  <div className={motion.panelSwitch}>
                    <div className={styles.cardHeader}>
                      <div className={styles.cardTitleGroup}>
                        <h2 className={styles.scoreTitle}><span aria-hidden="true" />双模型正面 PK 对比</h2>
                      </div>
                    </div>
                    {showWatermark && (
                      <div className={styles.chartWatermarkBody}><ChartSubBar styleOptions={watermarkOptions} /></div>
                    )}
                    <CompareView
                      scoreFormat={{ value: formatStudioScore, difference: formatStudioScoreDifference }}
                      selection={{ left: compareLeftIndex, right: compareRightIndex, change: (left, right) =>
                        changeRankingQuery({
                          [compareLeftKey]: displayModels[left]?.rowId ?? compareLeft ?? "",
                          [compareRightKey]: displayModels[right]?.rowId ?? compareRight ?? "",
                        }) }}
                      sortDirection={sortDirection}
                      sorted={displayModels}
                      metric={dataset.metric}
                      costLabel={dataset.costLabel ?? "每任务成本（USD）"}
                      customColors={customColors}
                    />
                  </div>
                )}
                </>}
                {footerMode !== "hidden" && (
                  <div className={styles.cardFooter} data-export-exclude={footerMode === "export-hide" ? "true" : undefined}>
                    <span>来源：{publicationSource(dataset, publicationSourceRows)}</span>
                    <span data-export-exclude="true">实时预览</span>
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
        </>
        )}
      </div>

      {presetOpen && (
        <PresetGallery
          onSelectPreset={handleApplyPreset}
          onCreateBlank={handleCreateBlank}
          onClose={() => setPresetOpen(false)}
        />
      )}
      {store.recovery && (
        <div className={styles.error} role="alert">
          <p>本地榜单含无法读取的草稿，原稿已保留。{store.recovery.reason}</p>
          <button type="button" id="studio-ranking-export-recovery" className={styles.chipBtn}
            onClick={() => { if (store.recovery) downloadJson(store.recovery.raw, "ranking-draft-recovery.json"); }}>
            下载原稿
          </button>
        </div>
      )}
      {providerLibOpen && <ProviderLibraryModal onClose={() => setProviderLibOpen(false)} />}
      {modelLibOpen && <ModelLibraryPicker mode="ranking" onAdd={addPresetModel} onClose={() => setModelLibOpen(false)} />}
      {studioMode === "ranking" && capsule?.boardId === activeBoard.id && (
        <ModelCapsuleEditor idPrefix="studio-ranking-capsule" title="编辑模型" models={capsuleRows}
          selectedKey={capsuleRow?.rowId ?? null} onSelect={rowId => setCapsule({ boardId: activeBoard.id, rowId })}
          onClose={() => setCapsule(null)}>
          {error && <p className={styles.error} role="alert">{error}</p>}
          {capsuleRow && capsuleRowId && (
            <div key={capsuleRowId} className={`${styles.metaGrid} ${motion.detailReveal}`}>
              <div className={styles.field}>
                <span>名称 / 思考档位</span>
                <ModelLabelEditor customEfforts={customEfforts} value={capsuleRow.name} rowNumber={capsuleIndex + 1}
                  nameTestId="studio-ranking-capsule-name" effortTestId="studio-ranking-capsule-effort"
                  onCommit={name => updateCapsuleRow(capsuleRowId, { name })} />
              </div>
              <div className={styles.field}>
                <label htmlFor="studio-ranking-capsule-provider">厂商</label>
                <ProviderCapsuleField id="studio-ranking-capsule-provider" defaultValue={capsuleRow.provider}
                  maxLength={60} onCommit={value => {
                    const provider = value.trim();
                    if (provider !== capsuleRow.provider) updateCapsuleRow(capsuleRowId, { provider });
                  }} />
              </div>
              <label className={styles.field}>分数
                <RankingNumberInput {...numberInputProps} row={capsuleRow} field="score" inputId="studio-ranking-capsule-score" ariaLabel="分数" />
              </label>
              <label className={styles.field}>成本
                <RankingNumberInput {...numberInputProps} row={capsuleRow} field="cost" inputId="studio-ranking-capsule-cost" ariaLabel="成本" />
              </label>
              <div className={styles.field}>
                <label htmlFor="studio-ranking-capsule-color">行色</label>
                <div className={styles.toolRow}>
                  <input id="studio-ranking-capsule-color" type="color" value={coloredRows[capsuleIndex].color}
                    onChange={event => updateCapsuleRow(capsuleRowId, { customColor: event.currentTarget.value })} />
                  {capsuleRow.customColor !== undefined && <button type="button" id="studio-ranking-capsule-reset-color"
                    className={styles.chipBtn} onClick={() => updateCapsuleRow(capsuleRowId, { customColor: undefined })}>恢复行色</button>}
                </div>
              </div>
            </div>
          )}
        </ModelCapsuleEditor>
      )}
    </main>
  );
}
