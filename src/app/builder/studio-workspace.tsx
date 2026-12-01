"use client";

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

import { copyChartPng, exportChartPng } from "./chart-library/export-chart-png";
import { resolveModelColor, type ColorPaletteMode } from "./color-palette";
import { CompareView } from "./compare-view";
import { CostChart, type ScatterLabelMode } from "./cost-chart";
import {
  fileToLogoDataUrl,
  removeCustomLogo,
  setCustomLogo,
  useCustomLogos,
  useCustomProviders,
} from "./custom-logos";
import { downloadJson } from "./download-json";
import type { LeaderboardPreset } from "./leaderboard-presets";
import {
  KNOWN_PROVIDERS,
  LEADERBOARD_STORAGE_KEY,
  createBlankDataset,
  createBoard,
  deleteBoard,
  duplicateBoard,
  loadLeaderboardStore,
  parsePastedTable,
  saveLeaderboardStore,
  updateBoardCustomColors,
  updateBoardDataset,
  type LeaderboardStoreState,
} from "./leaderboard-store";
import {
  type RankedModel,
  type RankingDataset,
  formatScore,
  positiveCostModels,
  providerBrand,
} from "./model-ranking";
import { PresetGallery } from "./preset-gallery";
import { ProviderLibraryModal } from "./provider-library-modal";
import { ScoreChart } from "./score-chart";
import { StudioMatrixMode } from "./studio-matrix-mode";
import { SingleQuadrantMatrixView } from "./studio-advanced-comparisons";
import { LollipopRankingChart, MultiModelCompareView, ProviderAggregateView } from "./studio-extra-views";
import { WorkspaceHeader } from "./workspace-header";
import { rankingToMarkdown } from "./markdown-export";
import { SingleCiWhiskerView } from "./studio-publishing-views";
import { ClevelandDotRankingView, GapToLeaderRankingView, PodiumLeaderboardView, TierListRankingView } from "./studio-ranking-styles";
import { MAX_SPLIT_WIDTH, MIN_SPLIT_WIDTH, useStudioSplitWidth } from "./use-studio-split";
import styles from "./builder.module.css";

type PreviewTab = "index" | "cost" | "quadrant" | "compare" | "lollipop" | "provider" | "multi" | "ci" | "tier" | "podium" | "gap" | "dot";
type InspectorTab = "data" | "style" | "axes";
type StudioTheme = "aa" | "dark" | "warm" | "academic";
type CanvasRatio = "auto" | "16:9" | "4:3" | "3:4";
type FooterMode = "export-hide" | "hidden" | "show";

const THEME_OPTIONS: readonly { id: StudioTheme; label: string; bg: string; swatch: string }[] = [
  { id: "aa", label: "AA 经典白", bg: "#ffffff", swatch: "linear-gradient(135deg, #ffffff 55%, #8842fd 55%)" },
  { id: "dark", label: "极客暗黑", bg: "#0f172a", swatch: "linear-gradient(135deg, #0f172a 55%, #38bdf8 55%)" },
  { id: "warm", label: "暖纸编辑", bg: "#faf7f2", swatch: "linear-gradient(135deg, #faf7f2 55%, #b45309 55%)" },
  { id: "academic", label: "学术极简", bg: "#ffffff", swatch: "linear-gradient(135deg, #ffffff 55%, #111111 55%)" },
];

const studioListeners = new Set<() => void>();
let studioCachedRaw: string | null = null;
let studioCachedStore: LeaderboardStoreState | null = null;

function subscribeStudioStore(listener: () => void): () => void {
  studioListeners.add(listener);
  if (typeof window !== "undefined") {
    window.addEventListener("storage", listener);
  }
  return () => {
    studioListeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", listener);
    }
  };
}

function readStudioStore(example: RankingDataset): LeaderboardStoreState {
  const raw = typeof window === "undefined" ? null : window.localStorage.getItem(LEADERBOARD_STORAGE_KEY);
  if (studioCachedStore && raw === studioCachedRaw) return studioCachedStore;
  const loaded = loadLeaderboardStore(example, "");
  studioCachedRaw = raw;
  studioCachedStore = loaded;
  return loaded;
}

function commitStudioStore(next: LeaderboardStoreState): void {
  saveLeaderboardStore(next);
  studioCachedRaw = typeof window === "undefined" ? null : window.localStorage.getItem(LEADERBOARD_STORAGE_KEY);
  studioCachedStore = next;
  studioListeners.forEach((listener) => listener());
}

function currentTimestampMs(): number {
  return new Date().getTime();
}

function DraftNumericInput({
  value,
  allowEmpty,
  allowNegative,
  placeholder,
  ariaLabel,
  onCommit,
}: {
  value: number | null;
  allowEmpty: boolean;
  allowNegative: boolean;
  placeholder: string;
  ariaLabel: string;
  onCommit: (next: number | null) => void;
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  const displayed = focused ? draft : value === null ? "" : String(value);

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={displayed}
      onFocus={() => {
        setFocused(true);
        setDraft(value === null ? "" : String(value));
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const trimmed = raw.trim().replace(/^[$¥]/, "").replace(/[% ,]/g, "");
        if (trimmed === "") {
          if (allowEmpty) onCommit(null);
          return;
        }
        if (trimmed === "-" || trimmed === "." || trimmed === "-." || trimmed.endsWith(".")) return;
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed)) return;
        if (!allowNegative && parsed < 0) return;
        onCommit(parsed);
      }}
      onBlur={() => {
        setFocused(false);
        const trimmed = draft.trim().replace(/^[$¥]/, "").replace(/[% ,]/g, "");
        if (trimmed === "") {
          if (allowEmpty) onCommit(null);
          return;
        }
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed) && (allowNegative || parsed >= 0)) {
          onCommit(parsed);
        }
      }}
    />
  );
}

export function StudioWorkspace({ example }: { example: RankingDataset }) {
  const split = useStudioSplitWidth();
  const serverSnapshot = useMemo<LeaderboardStoreState>(
    () => ({
      activeId: "default-example",
      boards: [{ id: "default-example", updatedAt: "", dataset: example, customColors: {} }],
    }),
    [example],
  );
  const store = useSyncExternalStore(
    subscribeStudioStore,
    () => readStudioStore(example),
    () => serverSnapshot,
  );

  const customProviders = useCustomProviders();
  const customLogos = useCustomLogos();

  const [studioMode, setStudioMode] = useState<"ranking" | "matrix">("ranking");
  const [topN, setTopN] = useState(0);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("index");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("data");
  const [editorCollapsed, setEditorCollapsed] = useState(false);

  // Pro styling & canvas state
  const [theme, setTheme] = useState<StudioTheme>("aa");
  const [canvasRatio, setCanvasRatio] = useState<CanvasRatio>("auto");
  const [orientation, setOrientation] = useState<"vertical" | "horizontal">("vertical");
  const [paletteMode, setPaletteMode] = useState<ColorPaletteMode>("provider");
  const [labelPosition, setLabelPosition] = useState<"auto" | "top" | "inside">("auto");
  const [modelColors, setModelColors] = useState<Record<string, string>>({});
  const [barRadius, setBarRadius] = useState<number>(4);
  const [showGrid, setShowGrid] = useState(true);
  const [footerMode, setFooterMode] = useState<FooterMode>("export-hide");
  const [showWatermark, setShowWatermark] = useState(true);
  const [showSubtitle, setShowSubtitle] = useState(true);
  const [scoreSuffix, setScoreSuffix] = useState("");
  const [watermarkText, setWatermarkText] = useState("");
  const [sortDirection, setSortDirection] = useState<"desc" | "asc">("desc");
  const [connectEfforts, setConnectEfforts] = useState(false);
  const [preserveOrder, setPreserveOrder] = useState(false);
  const [undoByBoard, setUndoByBoard] = useState<Record<string, RankingDataset[]>>({});
  const [initialByBoard, setInitialByBoard] = useState<Record<string, RankingDataset>>({});
  const lastUndoRef = useRef<{ boardId: string; ts: number }>({ boardId: "", ts: 0 });

  // Axes & annotation state
  const [xScaleMode, setXScaleMode] = useState<"log" | "linear">("log");
  const [yBaselineMode, setYBaselineMode] = useState<"auto" | "zero">("auto");
  const [labelPreference, setLabelMode] = useState<ScatterLabelMode | null>(null);
  const [refValueInput, setRefValueInput] = useState("");
  const [refLabel, setRefLabel] = useState("参考基线");
  const [highlightNames, setHighlightNames] = useState<string[]>([]);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [presetOpen, setPresetOpen] = useState(false);
  const [providerLibOpen, setProviderLibOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [copiedPng, setCopiedPng] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const previewCardRef = useRef<HTMLElement>(null);

  const activeBoard = store.boards.find((board) => board.id === store.activeId) ?? store.boards[0];
  const dataset = activeBoard.dataset;
  const footerNote = previewTab === "index"
    ? canvasRatio === "auto" ? "" : `画布 ${canvasRatio}`
    : showWatermark ? watermarkText.trim() : "";
  const customColors = activeBoard.customColors;
  const undoStack = undoByBoard[activeBoard.id] ?? [];

  const occurrences = new Map<string, number>();
  const coloredRows = dataset.models.map((model, index) => {
    const identity = JSON.stringify([activeBoard.id, model.provider, model.name]);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    const colorKey = JSON.stringify([identity, occurrence]);
    const override = modelColors[colorKey];
    const color = resolveModelColor(model, index, paletteMode,
      { [model.name]: override }, customColors, highlightNames, theme === "dark");
    return { model: { ...model, color }, original: model, colorKey };
  });
  const compareScores = (a: RankedModel, b: RankedModel) => sortDirection === "asc" ? a.score - b.score : b.score - a.score;
  const orderedRows = preserveOrder ? coloredRows : [...coloredRows].sort((a, b) => compareScores(a.model, b.model));
  const displayRows = orderedRows.slice(0, topN || orderedRows.length);
  const displayModels = displayRows.map(({ model }) => model);
  const sorted = preserveOrder ? [...displayModels].sort(compareScores) : displayModels;
  const costed = positiveCostModels(sorted);
  const rankingProps = { models: displayModels, metric: dataset.metric, formatLabel: formatStudioScore, customColors, dark: theme === "dark", highlightNames };
  const labelMode = labelPreference ?? (costed.length <= 12 ? "all" : "frontier");
  const activeProviders = [...new Set(dataset.models.map((model) => model.provider.trim()).filter(Boolean))];
  const allProviderOptions = [...new Set([...Object.keys(customProviders), ...KNOWN_PROVIDERS])];

  const themeBg = THEME_OPTIONS.find((item) => item.id === theme)?.bg ?? "#ffffff";
  const parsedRefValue = refValueInput.trim() === "" ? null : Number(refValueInput.trim());
  const activeRefLine =
    parsedRefValue !== null && Number.isFinite(parsedRefValue)
      ? { value: parsedRefValue, label: refLabel.trim() || "参考线" }
      : null;

  function updateStore(updater: (previous: LeaderboardStoreState) => LeaderboardStoreState) {
    commitStudioStore(updater(store));
  }

  function patchDataset(patch: Partial<RankingDataset>) {
    const now = currentTimestampMs();
    const shouldPush =
      lastUndoRef.current.boardId !== activeBoard.id || now - lastUndoRef.current.ts > 700;
    setInitialByBoard((prev) => (prev[activeBoard.id] ? prev : { ...prev, [activeBoard.id]: dataset }));
    if (shouldPush) {
      setUndoByBoard((prev) => ({
        ...prev,
        [activeBoard.id]: [...(prev[activeBoard.id] ?? []).slice(-19), dataset],
      }));
    }
    lastUndoRef.current = { boardId: activeBoard.id, ts: now };
    const nextDataset: RankingDataset = { ...dataset, ...patch };
    updateStore((previous) => updateBoardDataset(previous, activeBoard.id, nextDataset, new Date().toISOString()));
  }

  function handleUndo() {
    if (!undoStack.length) return;
    const previousDataset = undoStack[undoStack.length - 1];
    lastUndoRef.current = { boardId: "", ts: 0 };
    setUndoByBoard((prev) => ({
      ...prev,
      [activeBoard.id]: (prev[activeBoard.id] ?? []).slice(0, -1),
    }));
    updateStore((previous) => updateBoardDataset(previous, activeBoard.id, previousDataset, new Date().toISOString()));
  }

  const initialDataset = initialByBoard[activeBoard.id] ?? null;

  function handleRevertAll() {
    if (!initialDataset) return;
    lastUndoRef.current = { boardId: "", ts: 0 };
    setUndoByBoard((prev) => {
      const next = { ...prev };
      delete next[activeBoard.id];
      return next;
    });
    setInitialByBoard((prev) => {
      const next = { ...prev };
      delete next[activeBoard.id];
      return next;
    });
    updateStore((previous) => updateBoardDataset(previous, activeBoard.id, initialDataset, new Date().toISOString()));
  }

  function formatStudioScore(value: number): string {
    const base = dataset.metric === "分钟 / 任务" ? value.toFixed(1) : formatScore(value);
    return scoreSuffix ? `${base}${scoreSuffix}` : base;
  }

  function updateModel(index: number, patch: Partial<RankedModel>) {
    const nextModels = dataset.models.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
    patchDataset({ models: nextModels });
  }

  function moveModelRow(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= dataset.models.length) return;
    const next = [...dataset.models];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setPreserveOrder(true);
    patchDataset({ models: next });
  }

  function toggleHighlight(modelName: string) {
    setHighlightNames((previous) =>
      previous.includes(modelName)
        ? previous.filter((item) => item !== modelName)
        : [...previous, modelName],
    );
  }

  function setMeanReferenceLine() {
    if (!dataset.models.length) return;
    const avg = dataset.models.reduce((sum, item) => sum + item.score, 0) / dataset.models.length;
    setRefValueInput(avg.toFixed(1));
    setRefLabel("全榜均值");
  }

  function addModelRow() {
    const nextModels: RankedModel[] = [
      ...dataset.models,
      { name: `新条目 ${dataset.models.length + 1}`, provider: activeProviders[0] ?? "OpenAI", score: 50, cost: null, publicApi: true, featured: true },
    ];
    patchDataset({ models: nextModels });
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
    setPreserveOrder(false);
    patchDataset({ models: [...dataset.models].sort(compareScores) });
  }

  function applyPaste(mode: "replace" | "append") {
    setError("");
    setNotice("");
    try {
      const parsed = parsePastedTable(pasteText);
      const nextModels = mode === "replace" ? parsed.models : [...dataset.models, ...parsed.models];
      patchDataset({ models: nextModels });
      const warn = parsed.warnings.length ? `（跳过 ${parsed.warnings.length} 行异常）` : "";
      setNotice(`已导入 ${parsed.models.length} 条数据${warn}，右侧预览已实时更新。`);
      setPasteText("");
      setPasteOpen(false);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  function handleCreateBlank() {
    const nextDataset = createBlankDataset(`自定义榜单 ${store.boards.length + 1}`, "综合指数");
    updateStore((previous) => createBoard(previous, nextDataset, new Date().toISOString()));
    setHighlightNames([]);
    setPresetOpen(false);
    setError("");
  }

  function handleApplyPreset(preset: LeaderboardPreset) {
    const trajectory = preset.id === "aa-index-vs-tokens-202611";
    setSortDirection(preset.sortDirection ?? "desc");
    setPreserveOrder(false);
    setConnectEfforts(trajectory);
    setStudioMode("ranking");
    setTopN(0);
    setPreviewTab(trajectory ? "cost" : "index");
    if (trajectory) {
      setXScaleMode("log");
      setLabelMode("all");
    }
    if (preset.id === "aa-time-per-task-202611") {
      setOrientation("vertical");
      setLabelPosition("top");
      setScoreSuffix("");
    }
    const now = new Date().toISOString();
    updateStore((previous) => {
      const created = createBoard(previous, preset.dataset, now);
      return updateBoardCustomColors(created, created.activeId, preset.customColors, now);
    });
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
    if (!previewCardRef.current || exporting) return;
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
    setError("");
    try {
      await navigator.clipboard.writeText(rankingToMarkdown(dataset, displayModels, formatStudioScore));
      setCopiedMarkdown(true);
      setTimeout(() => setCopiedMarkdown(false), 2200);
    } catch (issue) {
      setCopiedMarkdown(false);
      setError(`Markdown 复制失败：${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  async function handleCopyPng() {
    if (!previewCardRef.current || exporting) return;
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
    const header = ["模型", "厂商", dataset.metric, dataset.costLabel ?? "成本(USD)", "公开API"];
    const csvRows = displayModels.map((m) => [
      `"${m.name.replace(/"/g, '""')}"`,
      `"${m.provider.replace(/"/g, '""')}"`,
      String(m.score),
      m.cost === null ? "" : String(m.cost),
      m.publicApi === null ? "" : String(m.publicApi),
    ].join(","));
    const csv = `\uFEFF${header.join(",")}\n${csvRows.join("\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${dataset.title.slice(0, 24) || "leaderboard"}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportJson() {
    const slug = dataset.title.replace(/[^\w\u4e00-\u9fa5-]+/g, "-").slice(0, 32) || "leaderboard";
    downloadJson(JSON.stringify({ ...dataset, models: displayRows.map(({ original }) => original) }, null, 2), `${slug}.json`);
  }

  const modeSwitch = (
    <div className={styles.studioModeSwitch} role="tablist" aria-label="自定义工作台模式">
      <button
        type="button"
        role="tab"
        id="studio-mode-ranking"
        className={styles.tabBtn}
        aria-selected={studioMode === "ranking"}
        onClick={() => setStudioMode("ranking")}
      >
        单榜排榜
      </button>
      <button
        type="button"
        role="tab"
        id="studio-mode-matrix"
        className={styles.tabBtn}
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
          <StudioMatrixMode modeSwitch={modeSwitch} split={split} />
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
              onClick={() => setEditorCollapsed((collapsed) => !collapsed)}
            >
              {editorCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            </button>
            {modeSwitch}
            <select
              id="studio-board-select"
              aria-label="选择正在编辑的榜单"
              className={styles.boardSelect}
              value={activeBoard.id}
              onChange={(event) => {
                updateStore((previous) => ({ ...previous, activeId: event.target.value }));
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
              disabled={!undoStack.length}
              onClick={handleUndo}
              title="撤销上一步数据修改"
            >
              <Undo2 size={13} /> 撤销{undoStack.length > 0 ? ` (${undoStack.length})` : ""}
            </button>
            <button
              type="button"
              id="studio-revert-all"
              className={styles.chipBtn}
              disabled={!initialDataset}
              onClick={handleRevertAll}
              title="一键还原当前榜单至编辑前的原始数据"
            >
              <RotateCcw size={13} /> 一键还原
            </button>
            <button
              type="button"
              className={styles.chipBtn}
              onClick={() => updateStore((previous) => duplicateBoard(previous, activeBoard.id, new Date().toISOString()))}
            >
              <Copy size={13} /> 复制
            </button>
            {store.boards.length > 1 ? (
              <button
                type="button"
                className={`${styles.chipBtn} ${styles.dangerBtn}`}
                onClick={() => updateStore((previous) => deleteBoard(previous, activeBoard.id, example, new Date().toISOString()))}
              >
                <Trash2 size={13} /> 删除
              </button>
            ) : (
              <button
                type="button"
                className={styles.chipBtn}
                onClick={() => updateStore((previous) => updateBoardDataset(previous, activeBoard.id, example, new Date().toISOString()))}
              >
                <RotateCcw size={13} /> 恢复示例
              </button>
            )}
          </div>
          <div className={styles.toolRow}>
            <button id="studio-export-csv" type="button" className={styles.iconBtn} onClick={exportCsv}>
              <Download size={14} /> CSV
            </button>
            <button id="studio-copy-md" aria-label="复制 Markdown" type="button" className={styles.iconBtn} onClick={copyMarkdown}>
              {copiedMarkdown ? <Check size={14} /> : <ClipboardCopy size={14} />}
              {copiedMarkdown ? "已复制 Markdown" : "Markdown"}
            </button>
            <button id="studio-export-json" type="button" className={styles.iconBtn} onClick={exportJson}>
              <Download size={14} /> JSON
            </button>
            <button id="studio-copy-png" type="button" className={styles.iconBtn} onClick={handleCopyPng} disabled={exporting}>
              {copiedPng ? <Check size={14} /> : <ClipboardCopy size={14} />}
              {copiedPng ? "已复制图片" : "复制图片"}
            </button>
            <button id="studio-export-png" type="button" className={styles.presetApplyBtn} onClick={savePreviewPng} disabled={exporting}>
              <ImageDown size={14} /> {exporting ? "导出中…" : "导出 PNG"}
            </button>
          </div>
        </div>

        {error && <p className={styles.error} role="alert">{error}</p>}
        {notice && (
          <div className={styles.notice}>
            <span>{notice}</span>
            <button type="button" className={styles.chipBtn} onClick={() => setNotice("")}>知道了</button>
          </div>
        )}

        <div
          className={`${styles.studioGrid} ${editorCollapsed ? styles.studioGridCollapsed : ""}`}
          style={!editorCollapsed ? ({ "--studio-left-width": `${split.width}px` } as CSSProperties) : undefined}
        >
          {!editorCollapsed && (
          <div className={styles.studioEditorPane}>
            <div className={styles.studioInspectorTabs} role="tablist" aria-label="编辑面板切换">
              <button type="button" role="tab" id="inspector-tab-data" aria-selected={inspectorTab === "data"} onClick={() => setInspectorTab("data")}>
                1. 数据与排序
              </button>
              <button type="button" role="tab" id="inspector-tab-style" aria-selected={inspectorTab === "style"} onClick={() => setInspectorTab("style")}>
                2. 样式与画布
              </button>
              <button type="button" role="tab" id="inspector-tab-axes" aria-selected={inspectorTab === "axes"} onClick={() => setInspectorTab("axes")}>
                3. 坐标与标注
              </button>
            </div>

            {inspectorTab === "data" && (
              <>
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
                      成本 / 价格维度
                      <input id="studio-cost-label-input" type="text" value={dataset.costLabel ?? "每任务成本（USD）"} onChange={(e) => patchDataset({ costLabel: e.target.value })} maxLength={60} />
                    </label>
                    <label className={styles.field}>
                      数据来源说明
                      <input id="studio-source-input" type="text" value={dataset.source} onChange={(e) => patchDataset({ source: e.target.value })} maxLength={160} />
                    </label>
                  </div>
                </section>

                <section className={styles.editorSection}>
                  <h3>
                    <span>批量粘贴</span>
                    <button type="button" className={styles.chipBtn} onClick={() => setPasteOpen((open) => !open)}>
                      <ClipboardPaste size={14} /> {pasteOpen ? "收起" : "展开粘贴"}
                    </button>
                  </h3>
                  {pasteOpen && (
                    <>
                      <textarea
                        id="studio-paste-input"
                        className={styles.pasteBox}
                        value={pasteText}
                        onChange={(event) => setPasteText(event.target.value)}
                        placeholder={"直接粘贴表格（列顺序：名称, 厂商, 分数, 成本(可选), 公开API(可选)）"}
                      />
                      <div className={styles.toolRow}>
                        <button type="button" className={styles.chipBtn} onClick={() => applyPaste("replace")}>覆盖列表</button>
                        <button type="button" className={styles.chipBtn} onClick={() => applyPaste("append")}>追加到末尾</button>
                      </div>
                    </>
                  )}
                </section>

                <section className={styles.editorSection}>
                  <h3>
                    <span>数据表 · {dataset.models.length} 条</span>
                    <span className={styles.toolRow}>
                      <button type="button" className={styles.chipBtn} onClick={sortModels}>
                        <ArrowDownWideNarrow size={14} /> {sortDirection === "asc" ? "按分升序" : "按分降序"}
                      </button>
                      <button type="button" id="studio-add-row" className={styles.chipBtn} onClick={addModelRow}>
                        <Plus size={14} /> 添加行
                      </button>
                    </span>
                  </h3>
                  <datalist id="studio-provider-options">
                    {allProviderOptions.map((provider) => <option key={provider} value={provider} />)}
                  </datalist>
                  <div className={styles.editorTableWrap}>
                    <table className={styles.editorTable}>
                      <thead>
                        <tr>
                          <th style={{ width: 28 }} title="点亮星标高亮主角模型">★</th>
                          <th style={{ width: 32 }}>色</th>
                          <th style={{ width: 185, minWidth: 175 }}>名称</th>
                          <th style={{ width: "20%" }}>厂商</th>
                          <th style={{ width: "13%" }}>分数</th>
                          <th style={{ width: "13%" }}>成本</th>
                          <th style={{ width: 52 }}>序</th>
                          <th style={{ width: 36 }}>删</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataset.models.map((row, index) => {
                          const isStarred = highlightNames.includes(row.name);
                          return (
                            <tr key={index}>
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
                              <td>
                                <input type="color" data-testid={`studio-model-color-${index}`}
                                  aria-label={`第 ${index + 1} 行模型颜色`} value={coloredRows[index].model.color}
                                  style={{ width: 24, height: 24, padding: 1, cursor: "pointer" }}
                                  onChange={(event) => {
                                    const color = event.currentTarget.value;
                                    setModelColors((previous) => ({ ...previous, [coloredRows[index].colorKey]: color }));
                                  }} />
                              </td>
                              <td>
                                <input type="text" aria-label={`第 ${index + 1} 行名称`} value={row.name} onChange={(e) => updateModel(index, { name: e.target.value })} />
                              </td>
                              <td>
                                <input type="text" list="studio-provider-options" aria-label={`第 ${index + 1} 行厂商`} value={row.provider} onChange={(e) => updateModel(index, { provider: e.target.value })} />
                              </td>
                              <td>
                                <DraftNumericInput
                                  value={row.score}
                                  allowEmpty={false}
                                  allowNegative={true}
                                  placeholder="0"
                                  ariaLabel={`第 ${index + 1} 行分数`}
                                  onCommit={(next) => {
                                    if (next !== null) updateModel(index, { score: next });
                                  }}
                                />
                              </td>
                              <td>
                                <DraftNumericInput
                                  value={row.cost}
                                  allowEmpty={true}
                                  allowNegative={false}
                                  placeholder="留空"
                                  ariaLabel={`第 ${index + 1} 行成本`}
                                  onCommit={(next) => updateModel(index, { cost: next })}
                                />
                              </td>
                              <td>
                                <span style={{ display: "inline-flex", gap: 2 }}>
                                  <button type="button" className={styles.logoResetBtn} onClick={() => moveModelRow(index, -1)} title="上移" aria-label="上移">
                                    <ArrowUp size={12} />
                                  </button>
                                  <button type="button" className={styles.logoResetBtn} onClick={() => moveModelRow(index, 1)} title="下移" aria-label="下移">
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
                  </div>
                </section>
              </>
            )}

            {inspectorTab === "style" && (
              <>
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
                    {coloredRows.some(({ colorKey }) => modelColors[colorKey]) && (
                      <button type="button" id="studio-reset-model-colors" className={styles.chipBtn}
                        onClick={() => {
                          const keys = new Set(coloredRows.map(({ colorKey }) => colorKey));
                          setModelColors((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => !keys.has(key))));
                        }}>重置颜色</button>
                    )}
                    <label className={styles.field}>
                      柱图方向
                      <select id="studio-orientation" value={orientation} onChange={(e) => setOrientation(e.target.value as "vertical" | "horizontal")}>
                        <option value="vertical">竖向柱图（AA 经典）</option>
                        <option value="horizontal">横向条形图（长名 / 小红书极佳）</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      画布宽度比例
                      <select id="studio-canvas-ratio" value={canvasRatio} onChange={(e) => setCanvasRatio(e.target.value as CanvasRatio)}>
                        <option value="auto">自适应全宽</option>
                        <option value="16:9">16:9 宽屏（推文 / PPT）</option>
                        <option value="4:3">4:3（博客 / 论文）</option>
                        <option value="3:4">3:4 竖图（小红书 / 手机）</option>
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
                      右上角水印
                      <select id="studio-show-watermark" value={showWatermark ? "show" : "hidden"} onChange={(e) => setShowWatermark(e.target.value === "show")}>
                        <option value="show">显示</option>
                        <option value="hidden">预览和导出都隐藏</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      副标题 / 项数
                      <select id="studio-show-subtitle" value={showSubtitle ? "show" : "hidden"} onChange={(e) => setShowSubtitle(e.target.value === "show")}>
                        <option value="show">显示</option>
                        <option value="hidden">预览和导出都隐藏</option>
                      </select>
                    </label>
                  </div>
                </section>

                <section className={styles.editorSection}>
                  <h3>数值单位后缀与自定义水印</h3>
                  <div className={styles.metaGrid}>
                    <label className={styles.field}>
                      数值显示后缀
                      <select id="studio-score-suffix" value={scoreSuffix} onChange={(e) => setScoreSuffix(e.target.value)}>
                        <option value="">无后缀（如 65）</option>
                        <option value="%">百分比（如 96.4%）</option>
                        <option value=" 分">分（如 94 分）</option>
                        <option value=" Elo">Elo（如 1,527 Elo）</option>
                        <option value=" tok/s">速度（如 2,450 tok/s）</option>
                        <option value=" ms">延迟（如 120 ms）</option>
                      </select>
                    </label>
                    <label className={styles.field}>
                      右上角水印文字
                      <input
                        id="studio-watermark-input"
                        type="text"
                        value={watermarkText}
                        onChange={(e) => setWatermarkText(e.target.value)}
                        placeholder="WildBench-AA"
                        maxLength={40}
                      />
                    </label>
                  </div>
                </section>
              </>
            )}

            {inspectorTab === "axes" && (
              <>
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
                        const hasCustomLogo = Boolean(customLogos[provider]);
                        return (
                          <div key={provider} className={styles.colorChip}>
                            <input
                              type="color"
                              aria-label={`${provider} 配色`}
                              value={resolvedColor}
                              onChange={(event) => {
                                const nextColors = { ...customColors, [provider]: event.target.value };
                                updateStore((previous) =>
                                  updateBoardCustomColors(previous, activeBoard.id, nextColors, new Date().toISOString()),
                                );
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
              </>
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
            <div className={styles.canvasFrame} data-ratio={canvasRatio}>
              <section ref={previewCardRef} className={styles.aaCard} data-theme={theme} aria-label="实时预览图卡">
                <div className={styles.previewHeader} data-export-exclude="true">
                  <div className={styles.aaCardTabs} role="tablist">
                    <button type="button" role="tab" id="studio-tab-index" className={styles.tabBtn} aria-selected={previewTab === "index"} onClick={() => setPreviewTab("index")}>
                      {orientation === "horizontal" ? "横向条形榜" : "排名柱图"}
                    </button>
                    <button type="button" role="tab" id="studio-tab-cost" className={styles.tabBtn} aria-selected={previewTab === "cost"} onClick={() => setPreviewTab("cost")}>
                      成本前沿散点
                    </button>
                    <button type="button" role="tab" id="studio-tab-compare" className={styles.tabBtn} aria-selected={previewTab === "compare"} onClick={() => setPreviewTab("compare")}>
                      双模型 PK
                    </button>
                    {([
                      ["quadrant", "性价比四象限"], ["lollipop", "棒棒糖排名"], ["provider", "厂商汇总"], ["multi", "多模型对比"],
                      ["ci", "CI 误差棒"], ["tier", "S/A/B/C 梯队榜"], ["podium", "Top-3 领奖台"], ["gap", "距榜首差距"], ["dot", "极简圆点榜"],
                    ] as const).map(([id, label]) => <button key={id} type="button" role="tab" id={`studio-tab-${id}`} className={styles.tabBtn} aria-selected={previewTab === id} onClick={() => setPreviewTab(id)}>{label}</button>)}
                  </div>
                  <div className={styles.previewControls}>
                    <select id="studio-sort-dir" aria-label="排名方向" className={styles.boardSelect} value={sortDirection}
                      onChange={event => { setSortDirection(event.target.value === "asc" ? "asc" : "desc"); setPreserveOrder(false); }}>
                      <option value="desc">越高越好（降序）</option>
                      <option value="asc">越低越好（升序）</option>
                    </select>
                    <select id="studio-top-n" aria-label="Top-N 快速切片" className={styles.boardSelect}
                      value={topN} onChange={event => setTopN(Number(event.target.value))}>
                      <option value={0}>显示全部</option>
                      {[5, 10, 15, 20].map(n => <option key={n} value={n}>Top {n}</option>)}
                    </select>
                    <button
                      type="button"
                      id="studio-quick-watermark"
                      className={styles.chipBtn}
                      aria-pressed={showWatermark}
                      title="点击切换右上角水印显示/隐藏（预览与导出同步）"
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

                {previewTab !== "index" && previewTab !== "cost" && previewTab !== "compare" && <>
                  <div className={styles.cardHeader}><div className={styles.cardTitleGroup}><h2 className={styles.scoreTitle}><span aria-hidden="true" />{dataset.title}</h2>{showSubtitle && <p className={styles.scoreCaption}>{dataset.metric}</p>}</div></div>
                  <div className={styles.chartBody}>
                    {previewTab === "tier" && <TierListRankingView {...rankingProps} />}
                    {previewTab === "podium" && <PodiumLeaderboardView {...rankingProps} />}
                    {previewTab === "gap" && <GapToLeaderRankingView key={activeBoard.id} {...rankingProps} />}
                    {previewTab === "dot" && <ClevelandDotRankingView {...rankingProps} referenceLine={activeRefLine} />}
                    {previewTab === "ci" && <SingleCiWhiskerView models={displayModels} metric={dataset.metric} formatLabel={formatStudioScore} customColors={customColors} dark={theme === "dark"} highlightNames={highlightNames} />}
                    {previewTab === "quadrant" && <SingleQuadrantMatrixView models={displayModels} metric={dataset.metric} costLabel={dataset.costLabel ?? "每任务成本（USD）"} formatLabel={formatStudioScore} customColors={customColors} dark={theme === "dark"} />}
                    {previewTab === "lollipop" && <LollipopRankingChart models={displayModels} metric={dataset.metric} formatLabel={formatStudioScore} dark={theme === "dark"} highlightNames={highlightNames} referenceLine={activeRefLine ?? null} />}
                    {previewTab === "provider" && <ProviderAggregateView models={displayModels} metric={dataset.metric} formatLabel={formatStudioScore} customColors={customColors} dark={theme === "dark"} />}
                    {previewTab === "multi" && <MultiModelCompareView key={activeBoard.id} models={sorted} metric={dataset.metric} costLabel={dataset.costLabel ?? "每任务成本（USD）"} formatLabel={formatStudioScore} dark={theme === "dark"} />}
                  </div>
                </>}

                {previewTab === "index" && (
                  <>
                    <div className={styles.cardHeader}>
                      <div className={styles.cardTitleGroup}>
                        <h2 className={styles.scoreTitle}><span aria-hidden="true" />{dataset.title}</h2>
                        {showSubtitle && <p className={styles.scoreCaption}>
                          {dataset.metric} · 共 {displayModels.length} 项
                          {highlightNames.length > 0 && ` · 高亮 ${highlightNames.join(" / ")}`}
                        </p>}
                      </div>
                    </div>
                    <div className={styles.chartBody}>
                      <ScoreChart
                        models={displayModels}
                        metric={dataset.metric}
                        selectedProvider={null}
                        plotId="studio-score-plot"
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
                          showWatermark,
                          watermarkText,
                          referenceLine: activeRefLine,
                          highlightNames,
                        }}
                      />
                    </div>
                  </>
                )}

                {previewTab === "cost" && (
                  <>
                    <div className={styles.cardHeader}>
                      <div className={styles.cardTitleGroup}>
                        <h2 className={styles.scoreTitle}><span aria-hidden="true" />{dataset.metric} vs. {dataset.costLabel ?? "每任务成本（USD）"}</h2>
                        {showSubtitle && <p className={styles.scoreCaption}>{costed.length} 项 · {dataset.costLabel ?? "每任务成本（USD）"}</p>}
                      </div>
                    </div>
                    <div className={styles.chartBody}>
                      <CostChart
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
                        styleOptions={{ showWatermark, watermarkText }}
                      />
                    </div>
                  </>
                )}

                {previewTab === "compare" && (
                  <>
                    <div className={styles.cardHeader}>
                      <div className={styles.cardTitleGroup}>
                        <h2 className={styles.scoreTitle}><span aria-hidden="true" />双模型正面 PK 对比</h2>
                      </div>
                    </div>
                    <CompareView
                      sorted={sorted}
                      metric={dataset.metric}
                      costLabel={dataset.costLabel ?? "每任务成本（USD）"}
                      customColors={customColors}
                    />
                  </>
                )}
                {footerMode !== "hidden" && (
                  <div className={styles.cardFooter} data-export-exclude={footerMode === "export-hide" ? "true" : undefined}>
                    <span>来源：{dataset.source}</span>
                    <span data-export-exclude={footerNote ? undefined : "true"}>{footerNote || "实时预览"}</span>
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
      {providerLibOpen && <ProviderLibraryModal onClose={() => setProviderLibOpen(false)} />}
    </main>
  );
}
