"use client";

import { type CSSProperties, type ReactNode, useRef, useState } from "react";
import {
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Download,
  ImageDown,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";

import { copyChartPng, exportChartPng } from "./chart-library/export-chart-png";
import { MetricView } from "./chart-library/metric-views";
import { releasePresets } from "./chart-library/release-presets";
import { formatValue, type ChartMeasure, type MetricChartSpec, type MetricRow, type ValueFormat } from "./chart-library/chart-spec";
import { ProviderMark } from "./chart-tooltip";
import { resolveModelColorList, type ColorPaletteMode } from "./color-palette";
import { MatrixAaRawStackView, MatrixBenchmarkGroupedView, MatrixMultiPanelPosterView, MatrixRadarView, MatrixSlopeRankView, MatrixDeltaBaselineView } from "./studio-matrix-extra-views";
import { MatrixDumbbellView, MatrixStackedBreakdownView, MatrixWinRateMatrixView } from "./studio-advanced-comparisons";
import { useCustomProviders } from "./custom-logos";
import { KNOWN_PROVIDERS } from "./leaderboard-store";
import { exportMatrixCsv, loadSavedMatrix, parsePastedMatrix, saveSavedMatrix } from "./matrix-store";
import { ScoreChart } from "./score-chart";
import { computeWeightedRanking, normalizeColumn, toWeightedRankedModels, usesNormalizedWeightedScore } from "./weighted-ranking";
import { columnLeaders, matrixToMarkdown } from "./markdown-export";
import { MatrixOverlayGainView } from "./studio-overlay-views";
import { MatrixWaterfallDeltaView } from "./studio-publishing-views";
import { MAX_SPLIT_WIDTH, MIN_SPLIT_WIDTH, type useStudioSplitWidth } from "./use-studio-split";
import styles from "./builder.module.css";

interface MatrixPresetOption {
  id: string;
  label: string;
  spec: MetricChartSpec;
}

type MatrixTheme = "aa" | "dark" | "warm" | "academic";
type CellStyleMode = "academic" | "heatmap" | "bars";

const MATRIX_INSPECTOR_TABS = [["data", "数据表"], ["columns", "基准与权重"], ["style", "标题与样式"]] as const;

const MATRIX_TABS = [
  ["table", "论文对比大表"], ["bench-group", "按基准并列"], ["poster", "多表合一海报"],
  ["weighted-bar", "加权综合柱图"], ["dumbbell", "哑铃区间图"], ["winrate", "两两胜率矩阵"],
  ["stacked", "能力构成堆叠"], ["raw-stack", "AA 原始堆叠"], ["group", "按模型分组"], ["radar", "归一化雷达图"],
  ["slope", "排名变化图"], ["delta", "基线差异表"], ["waterfall", "贡献瀑布图"],
  ["overlay-gain", "双层增益柱图"],
] as const;

const MATRIX_THEMES: readonly { id: MatrixTheme; label: string; bg: string }[] = [
  { id: "aa", label: "AA 经典白", bg: "#ffffff" },
  { id: "dark", label: "极客暗黑", bg: "#0f172a" },
  { id: "warm", label: "暖纸编辑", bg: "#faf7f2" },
  { id: "academic", label: "学术极简", bg: "#ffffff" },
];

const MATRIX_PRESETS: readonly MatrixPresetOption[] = releasePresets
  .filter((item): item is typeof item & { spec: MetricChartSpec } => "measures" in item.spec)
  .map((item) => ({
    id: item.id,
    label: item.shortLabel,
    spec: item.spec,
  }));

function formatCell(value: number | null, format: ValueFormat): string {
  return value === null ? "—" : formatValue(value, format);
}

function heatmapCellStyle(norm: number | null, isDark: boolean): { backgroundColor: string; fontWeight?: number; color?: string } | undefined {
  if (norm === null) return undefined;
  const alpha = 0.06 + norm * (isDark ? 0.4 : 0.28);
  return {
    backgroundColor: isDark ? `rgba(167, 139, 250, ${alpha.toFixed(3)})` : `rgba(124, 58, 237, ${alpha.toFixed(3)})`,
    fontWeight: norm >= 0.85 ? 700 : undefined,
    color: isDark ? "#f8fafc" : norm >= 0.85 ? "#4c1d95" : undefined,
  };
}

function MatrixCellInput({
  value,
  onCommit,
}: {
  value: number | null | undefined;
  onCommit: (next: number | null) => void;
}) {
  const normalized = value === undefined ? null : value;
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(normalized === null ? "" : String(normalized));
  const displayed = focused ? draft : normalized === null ? "" : String(normalized);

  return (
    <input
      type="text"
      inputMode="decimal"
      value={displayed}
      placeholder="—"
      onFocus={() => {
        setFocused(true);
        setDraft(normalized === null ? "" : String(normalized));
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const trimmed = raw.trim().replace(/[%$,]/g, "");
        if (trimmed === "") {
          onCommit(null);
          return;
        }
        if (trimmed === "-" || trimmed === "." || trimmed === "-." || trimmed.endsWith(".")) return;
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed)) onCommit(parsed);
      }}
      onBlur={() => {
        setFocused(false);
        const trimmed = draft.trim().replace(/[%$,]/g, "");
        if (trimmed === "") {
          onCommit(null);
          return;
        }
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed)) onCommit(parsed);
      }}
    />
  );
}

export function StudioMatrixMode({ modeSwitch, split }: { modeSwitch: ReactNode; split: ReturnType<typeof useStudioSplitWidth> }) {
  const [inspectorTab, setInspectorTab] = useState<typeof MATRIX_INSPECTOR_TABS[number][0]>("data");
  const customProviders = useCustomProviders();
  const [spec, setSpec] = useState<MetricChartSpec>(() => loadSavedMatrix(MATRIX_PRESETS[0].spec));
  const [presetId, setPresetId] = useState(() => MATRIX_PRESETS.find((item) => item.spec.title === spec.title)?.id ?? "custom-saved");
  const [viewMode, setViewMode] = useState<typeof MATRIX_TABS[number][0]>("table");
  const [theme, setTheme] = useState<MatrixTheme>("aa");
  const [paletteMode, setPaletteMode] = useState<ColorPaletteMode>("provider");
  const [protagonistIndex, setProtagonistIndex] = useState<number | null>(null);
  const [rowColorOverrides, setRowColorOverrides] = useState<Record<string, string>>({});
  const [cellStyle, setCellStyle] = useState<CellStyleMode>("academic");
  const [weights, setWeights] = useState<number[]>(() => spec.measures.map(() => 50));
  const [sortByWeighted, setSortByWeighted] = useState(false);
  const [showAverage, setShowAverage] = useState(true);
  const [footerMode, setFooterMode] = useState<"export-hide" | "hidden" | "show">("export-hide");
  const [showSubtitle, setShowSubtitle] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [exporting, setExporting] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [copiedPng, setCopiedPng] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const previewRef = useRef<HTMLElement>(null);

  const allProviderOptions = [...new Set([...Object.keys(customProviders), ...KNOWN_PROVIDERS])];
  const themeBg = MATRIX_THEMES.find((t) => t.id === theme)?.bg ?? "#ffffff";
  // The palette resolver uses names as keys. Positional keys keep duplicate and editable names independent.
  const colorTargets = spec.rows.map((row, index) => ({ provider: row.provider, name: `row-${index}` }));
  const protagonistName = protagonistIndex === null ? null : colorTargets[protagonistIndex]?.name;
  const providerColors = Object.fromEntries(Object.entries(customProviders).map(([name, entry]) => [name, entry.color]));
  const rowColors = resolveModelColorList(colorTargets, paletteMode, rowColorOverrides, providerColors, protagonistName ? [protagonistName] : [], theme === "dark");
  const comparisonProps = { spec, dark: theme === "dark", rowColors, protagonistIndex };
  const effectiveWeights = spec.measures.map((_, idx) => weights[idx] ?? 50);
  const totalWeight = effectiveWeights.reduce((sum, value) => sum + value, 0);
  const isNormalizedWeighted = usesNormalizedWeightedScore(spec.measures, effectiveWeights);
  const weightedFormat: ValueFormat = isNormalizedWeighted ? "number" : (spec.measures[0]?.format ?? "number");

  function commitSpec(updater: (current: MetricChartSpec) => MetricChartSpec) {
    setSpec((current) => {
      const next = updater(current);
      saveSavedMatrix(next);
      return next;
    });
  }

  function resetRowAppearance() {
    setRowColorOverrides({});
    setProtagonistIndex(null);
  }

  function setRowColor(index: number, value: string | null) {
    setRowColorOverrides(current => {
      const next = { ...current };
      if (value === null) delete next[`row-${index}`];
      else next[`row-${index}`] = value;
      return next;
    });
  }

  function loadPreset(id: string) {
    const found = MATRIX_PRESETS.find((item) => item.id === id);
    if (!found) return;
    resetRowAppearance();
    setPresetId(id);
    if (found.id === "release-pass1-vs-cons") setViewMode("overlay-gain");
    if (found.spec.kind === "stack") setViewMode("raw-stack");
    setWeights(found.spec.measures.map(() => 50));
    commitSpec(() => ({
      ...found.spec,
      measures: found.spec.measures.map((m) => ({ ...m })),
      rows: found.spec.rows.map((r) => ({ ...r, values: [...r.values] })),
    }));
    setError("");
  }

  function createBlankTable() {
    resetRowAppearance();
    setPresetId("custom-blank");
    setWeights([50, 50, 50]);
    commitSpec(() => ({
      kind: "matrix",
      title: "自定义多基准模型对比表",
      description: "自由增删基准列与模型行，每列最优成绩自动加粗高亮。",
      source: "自定义评测对比表",
      referenceUrl: "#",
      measures: [
        { label: "基准 A", format: "percent", better: "higher", scale: "linear", reversed: false },
        { label: "基准 B", format: "percent", better: "higher", scale: "linear", reversed: false },
        { label: "基准 C", format: "percent", better: "higher", scale: "linear", reversed: false },
      ],
      rows: [
        { name: "Model Alpha", provider: "Anthropic", group: "Anthropic", values: [88.5, 82.0, 91.2], publicApi: true },
        { name: "Model Beta", provider: "OpenAI", group: "OpenAI", values: [86.2, 85.4, 89.0], publicApi: true },
        { name: "Model Gamma", provider: "Google", group: "Google", values: [84.9, 83.8, 92.4], publicApi: true },
      ],
    }));
    setError("");
  }

  function applyPaste() {
    setError("");
    setNotice("");
    try {
      const parsed = parsePastedMatrix(pasteText);
      resetRowAppearance();
      setWeights(parsed.measures.map(() => 50));
      commitSpec((current) => ({
        ...current,
        measures: parsed.measures,
        rows: parsed.rows,
      }));
      const warn = parsed.warnings.length ? `（${parsed.warnings.length} 条提示）` : "";
      setNotice(`已解析 ${parsed.rows.length} 行 × ${parsed.measures.length} 列基准数据${warn}，并自动保存到本地。`);
      setPasteText("");
      setPasteOpen(false);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  function updateMeasure(index: number, patch: Partial<ChartMeasure>) {
    commitSpec((current) => ({
      ...current,
      measures: current.measures.map((m, idx) => (idx === index ? { ...m, ...patch } : m)),
    }));
  }

  function addMeasure() {
    setWeights((current) => [...spec.measures.map((_, idx) => current[idx] ?? 50), 50]);
    commitSpec((current) => ({
      ...current,
      measures: [
        ...current.measures,
        { label: `新基准 ${current.measures.length + 1}`, format: "percent", better: "higher", scale: "linear", reversed: false },
      ],
      rows: current.rows.map((row) => ({ ...row, values: [...row.values, null] })),
    }));
  }

  function removeMeasure(index: number) {
    if (spec.measures.length <= 1) {
      setError("对比表至少需要保留 1 列基准。");
      return;
    }
    setError("");
    setWeights((current) => spec.measures.map((_, idx) => current[idx] ?? 50).filter((_, idx) => idx !== index));
    commitSpec((current) => ({
      ...current,
      measures: current.measures.filter((_, idx) => idx !== index),
      rows: current.rows.map((row) => ({ ...row, values: row.values.filter((_, idx) => idx !== index) })),
    }));
  }

  function updateWeight(index: number, value: number) {
    setWeights((current) => spec.measures.map((_, idx) => (idx === index ? value : current[idx] ?? 50)));
  }

  function resetWeights() {
    setWeights(spec.measures.map(() => 50));
  }

  function updateRow(rowIndex: number, patch: Partial<MetricRow>) {
    commitSpec((current) => ({
      ...current,
      rows: current.rows.map((row, idx) => (idx === rowIndex ? { ...row, ...patch } : row)),
    }));
  }

  function updateCellValue(rowIndex: number, colIndex: number, parsed: number | null) {
    commitSpec((current) => ({
      ...current,
      rows: current.rows.map((row, rIdx) =>
        rIdx === rowIndex
          ? { ...row, values: row.values.map((v, cIdx) => (cIdx === colIndex ? parsed : v)) }
          : row,
      ),
    }));
  }

  function addRow() {
    commitSpec((current) => ({
      ...current,
      rows: [
        ...current.rows,
        {
          name: `新模型 ${current.rows.length + 1}`,
          provider: "OpenAI",
          group: "OpenAI",
          values: current.measures.map(() => null),
          publicApi: true,
        },
      ],
    }));
  }

  function removeRow(index: number) {
    if (spec.rows.length <= 1) {
      setError("对比表至少需要保留 1 行模型。");
      return;
    }
    setError("");
    setProtagonistIndex(current => current === null || current === index ? null : current > index ? current - 1 : current);
    setRowColorOverrides(current => Object.fromEntries(spec.rows.flatMap((_, i) => {
      const color = current[`row-${i}`];
      return i !== index && color ? [[`row-${i > index ? i - 1 : i}`, color]] : [];
    })));
    commitSpec((current) => ({
      ...current,
      rows: current.rows.filter((_, idx) => idx !== index),
    }));
  }

  async function savePng() {
    if (!previewRef.current || exporting) return;
    setExporting(true);
    setError("");
    try {
      await exportChartPng(previewRef.current, `comparison-table-${theme}-${viewMode}.png`, themeBg);
    } catch (issue) {
      setError(`图片导出失败：${issue instanceof Error ? issue.message : String(issue)}`);
    } finally {
      setExporting(false);
    }
  }

  async function copyMarkdown() {
    setError("");
    try {
      await navigator.clipboard.writeText(matrixToMarkdown(spec, weightedRows, showAverage, weightedFormat));
      setCopiedMarkdown(true);
      setTimeout(() => setCopiedMarkdown(false), 2200);
    } catch (issue) {
      setCopiedMarkdown(false);
      setError(`Markdown 复制失败：${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  async function handleCopyPng() {
    if (!previewRef.current || exporting) return;
    setExporting(true);
    setError("");
    try {
      await copyChartPng(previewRef.current, themeBg);
      setCopiedPng(true);
      setTimeout(() => setCopiedPng(false), 2200);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setExporting(false);
    }
  }

  function handleExportCsv() {
    const csv = exportMatrixCsv(spec);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${spec.title.slice(0, 24) || "comparison-table"}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const leaders = spec.measures.map((m, idx) => columnLeaders(spec.rows, idx, m.better));
  const normalizedByCol = spec.measures.map((m, idx) => normalizeColumn(spec.rows, idx, m.better));
  const weightedRows = computeWeightedRanking(spec.rows, spec.measures, effectiveWeights, sortByWeighted);
  const rankedRows = computeWeightedRanking(spec.rows, spec.measures, effectiveWeights, true).filter(item => item.weightedScore !== null);
  const weightedChartModels = toWeightedRankedModels(rankedRows).map((model, i) => ({
    ...model, color: rowColors[rankedRows[i].originalIndex],
  }));
  const validWeighted = [...new Set(weightedRows.map((item) => item.weightedScore).filter((v): v is number => v !== null))].sort((a, b) => b - a);
  const bestWeighted = validWeighted[0] ?? null;
  const secondWeighted = validWeighted[1] ?? null;

  return (
    <>
      <div className={styles.studioTopBar}>
        <div className={styles.boardSwitcherRow}>
          <button
            type="button"
            id="studio-matrix-toggle-drawer"
            title={collapsed ? "展开编辑区" : "收起编辑区"}
            aria-expanded={!collapsed}
            className={styles.iconBtn}
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
          {modeSwitch}
          <select
            id="studio-matrix-preset-select"
            aria-label="选择论文发布对比表预设"
            className={styles.boardSelect}
            value={presetId}
            onChange={(event) => loadPreset(event.target.value)}
          >
            {MATRIX_PRESETS.map((item) => (
              <option key={item.id} value={item.id}>
                预设：{item.label}（{item.spec.rows.length}×{item.spec.measures.length}）
              </option>
            ))}
            {presetId === "custom-saved" && <option value="custom-saved">已保存的自定义表</option>}
            {presetId === "custom-blank" && <option value="custom-blank">空白自定义对比表</option>}
          </select>
          <button type="button" id="studio-matrix-reset-preset" className={styles.chipBtn}
            onClick={() => loadPreset(presetId.startsWith("custom-") ? MATRIX_PRESETS[0].id : presetId)}>
            <RotateCcw size={13} /> 重置
          </button>
          <button type="button" className={styles.chipBtn} onClick={createBlankTable}>
            <Plus size={13} /> 新建
          </button>
        </div>
        <div className={styles.toolRow}>
          <button type="button" className={styles.iconBtn} onClick={handleExportCsv}>
            <Download size={14} /> CSV
          </button>
          <button type="button" id="studio-matrix-copy-md" aria-label="复制 Markdown" className={styles.iconBtn} onClick={copyMarkdown}>
            {copiedMarkdown ? <Check size={14} /> : <ClipboardCopy size={14} />}
            {copiedMarkdown ? "已复制 Markdown" : "Markdown"}
          </button>
          <button type="button" id="studio-matrix-copy-png" className={styles.iconBtn} onClick={handleCopyPng} disabled={exporting}>
            {copiedPng ? <Check size={14} /> : <ClipboardCopy size={14} />}
            {copiedPng ? "已复制" : "复制图片"}
          </button>
          <button type="button" id="studio-matrix-export-png" className={styles.presetApplyBtn} onClick={savePng} disabled={exporting}>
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
        className={`${styles.studioGrid} ${collapsed ? styles.studioGridCollapsed : ""}`}
        style={!collapsed ? ({ "--studio-left-width": `${split.width}px` } as CSSProperties) : undefined}
      >
        {!collapsed && (
          <div className={styles.studioEditorPane}>
            <div className={styles.studioInspectorTabs} role="tablist" aria-label="对比表编辑面板">
              {MATRIX_INSPECTOR_TABS.map(([id, label]) => (
                <button key={id} id={`studio-matrix-inspector-${id}`} type="button" role="tab"
                  aria-selected={inspectorTab === id} onClick={() => setInspectorTab(id)}>{label}</button>
              ))}
            </div>
            {inspectorTab === "data" && (
              <section className={styles.editorSection}>
                <h3>
                  <span>数据表 · {spec.rows.length} 行</span>
                  <button type="button" id="studio-matrix-add-row" className={styles.chipBtn} onClick={addRow}>
                    <Plus size={13} /> 添加模型行
                  </button>
                  <button type="button" id="studio-matrix-toggle-paste" className={styles.chipBtn} aria-expanded={pasteOpen} onClick={() => setPasteOpen((o) => !o)}>
                    <ClipboardPaste size={13} /> {pasteOpen ? "收起粘贴" : "批量粘贴"}
                  </button>
                </h3>
                {pasteOpen && (
                  <>
                    <textarea
                      id="studio-matrix-paste-input"
                      className={styles.pasteBox}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder={"直接粘贴论文表格或 Excel（首行为表头，如：模型, 厂商, AIME 2025, GPQA, SWE-bench）"}
                    />
                    <div className={styles.toolRow}>
                      <button type="button" id="studio-matrix-paste-apply" className={styles.presetApplyBtn} onClick={applyPaste}>
                        解析并替换当前对比表
                      </button>
                    </div>
                  </>
                )}
                <datalist id="studio-matrix-providers">
                  {allProviderOptions.map((p) => <option key={p} value={p} />)}
                </datalist>
                <div className={styles.editorTableWrap}>
                  <table className={styles.editorTable}>
                    <thead>
                      <tr>
                        <th style={{ minWidth: 175, width: 185 }}>模型 / 对象</th>
                        <th style={{ minWidth: 112 }}>厂商</th>
                        <th style={{ width: 44, minWidth: 44 }}>配色</th>
                        {spec.measures.map((m, idx) => (
                          <th key={idx} style={{ minWidth: 78 }}>{m.label}</th>
                        ))}
                        <th style={{ width: 40 }}>删</th>
                      </tr>
                    </thead>
                    <tbody>
                      {spec.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          <td>
                            <input type="text" value={row.name} onChange={(e) => updateRow(rIdx, { name: e.target.value })} />
                          </td>
                          <td>
                            <input
                              type="text"
                              list="studio-matrix-providers"
                              title={row.provider}
                              value={row.provider}
                              onChange={(e) => updateRow(rIdx, { provider: e.target.value, group: e.target.value })}
                            />
                          </td>
                          <td>
                            <input type="color" id={`studio-matrix-color-${rIdx}`} aria-label={`${row.name} 自定义颜色`}
                              value={rowColors[rIdx]} onChange={event => setRowColor(rIdx, event.target.value)} style={{ width: 32, padding: 1 }} />
                            {rowColorOverrides[`row-${rIdx}`] && <button type="button" id={`studio-matrix-color-reset-${rIdx}`}
                              aria-label={`重置 ${row.name} 颜色`} className={styles.chipBtn} onClick={() => setRowColor(rIdx, null)}><RotateCcw size={12} /></button>}
                          </td>
                          {spec.measures.map((_, cIdx) => (
                            <td key={cIdx}>
                              <MatrixCellInput
                                value={row.values[cIdx]}
                                onCommit={(next) => updateCellValue(rIdx, cIdx, next)}
                              />
                            </td>
                          ))}
                          <td style={{ textAlign: "center" }}>
                            <button type="button" className={`${styles.chipBtn} ${styles.dangerBtn}`} onClick={() => removeRow(rIdx)} aria-label={`删除 ${row.name}`}>
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
            {inspectorTab === "columns" && (
              <>
                <section className={styles.editorSection}>
                  <h3>
                    <span>基准列配置（{spec.measures.length} 列）</span>
                    <button type="button" id="studio-matrix-add-col" className={styles.chipBtn} onClick={addMeasure}>
                      <Plus size={13} /> 添加基准列
                    </button>
                  </h3>
                  <div className={styles.matrixColList}>
                    {spec.measures.map((measure, idx) => (
                      <div key={idx} className={styles.matrixColRow}>
                        <input
                          type="text"
                          aria-label={`第 ${idx + 1} 列基准名`}
                          value={measure.label}
                          onChange={(e) => updateMeasure(idx, { label: e.target.value })}
                        />
                        <select
                          aria-label={`第 ${idx + 1} 列单位`}
                          value={measure.format}
                          onChange={(e) => updateMeasure(idx, { format: e.target.value as ValueFormat })}
                        >
                          <option value="percent">百分比 (%)</option>
                          <option value="number">纯数字</option>
                          <option value="usd">美元 ($)</option>
                        </select>
                        <select
                          aria-label={`第 ${idx + 1} 列方向`}
                          value={measure.better}
                          onChange={(e) => updateMeasure(idx, { better: e.target.value as "higher" | "lower" })}
                        >
                          <option value="higher">越高越好</option>
                          <option value="lower">越低越好</option>
                        </select>
                        <button type="button" className={`${styles.chipBtn} ${styles.dangerBtn}`} onClick={() => removeMeasure(idx)} aria-label={`删除列 ${measure.label}`}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
                <section className={styles.editorSection}>
                  <h3>自定义加权排榜（实时重算）</h3>
                  <div className={styles.toolRow}>
                    <label className={styles.chipBtn} style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        id="studio-matrix-sort-weighted"
                        checked={sortByWeighted}
                        onChange={(e) => setSortByWeighted(e.target.checked)}
                        style={{ marginRight: 4 }}
                      />
                      按加权分排序
                    </label>
                    <button type="button" id="studio-matrix-reset-weights" className={styles.chipBtn} onClick={resetWeights}>
                      <RotateCcw size={12} /> 等权
                    </button>
                    <label className={styles.chipBtn} style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        id="studio-matrix-show-weighted"
                        checked={showAverage}
                        onChange={(e) => setShowAverage(e.target.checked)}
                        style={{ marginRight: 4 }}
                      />
                      显示加权分列
                    </label>
                  </div>
                  <p className={styles.note}>
                    {!isNormalizedWeighted
                      ? "当前启用基准同单位且均为越高越好，按权重直接计算加权均分；拖至 0 可临时剔除该基准。"
                      : "检测到混合单位或包含“越低越好”指标，系统自动按列方向 Min-Max 归一化至 0–100 后再加权汇总。"}
                  </p>
                  <div className={styles.weightGrid}>
                    {spec.measures.map((measure, idx) => {
                      const pct = totalWeight > 0 ? Math.round((effectiveWeights[idx] / totalWeight) * 100) : 0;
                      return (
                        <div key={idx} className={styles.weightRow}>
                          <span title={measure.label}>{measure.label}</span>
                          <input
                            type="range"
                            id={`studio-matrix-weight-${idx}`}
                            aria-label={`${measure.label} 权重`}
                            min={0}
                            max={100}
                            step={5}
                            value={effectiveWeights[idx]}
                            onChange={(e) => updateWeight(idx, Number(e.target.value))}
                          />
                          <strong>{pct}%</strong>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </>
            )}
            {inspectorTab === "style" && (
              <section className={styles.editorSection}>
                <h3>对比表标题与来源（自动保存至本机）</h3>
                <label className={styles.field}>
                  主标题
                  <input type="text" value={spec.title} onChange={(e) => commitSpec((c) => ({ ...c, title: e.target.value }))} />
                </label>
                <label className={styles.field}>
                  数据来源说明
                  <input type="text" value={spec.source} onChange={(e) => commitSpec((c) => ({ ...c, source: e.target.value }))} />
                </label>
                <label className={styles.field}>
                  副标题 / 口径说明
                  <input type="text" value={spec.description} onChange={(e) => commitSpec((c) => ({ ...c, description: e.target.value }))} />
                </label>
                <div className={styles.metaGrid}>
                  <select
                    id="studio-matrix-theme"
                    aria-label="对比表主题皮肤"
                    className={styles.boardSelect}
                    value={theme}
                    onChange={(e) => setTheme(e.target.value as MatrixTheme)}
                  >
                    {MATRIX_THEMES.map((item) => (
                      <option key={item.id} value={item.id}>皮肤：{item.label}</option>
                    ))}
                  </select>
                  <select id="studio-matrix-palette" className={styles.boardSelect} aria-label="配色" value={paletteMode}
                    onChange={event => setPaletteMode(event.target.value as ColorPaletteMode)}>
                    <option value="provider">配色：按厂商色</option><option value="distinct">配色：高区分度多彩</option><option value="protagonist">配色：主角撞色</option>
                  </select>
                  <select id="studio-matrix-protagonist" className={styles.boardSelect} aria-label="主角模型" value={protagonistIndex ?? ""}
                    onChange={event => setProtagonistIndex(event.target.value === "" ? null : Number(event.target.value))}>
                    <option value="">主角模型：无</option>
                    {spec.rows.map((row, index) => <option key={index} value={index}>主角模型：{row.name}</option>)}
                  </select>
                  <select
                    id="studio-matrix-cell-style"
                    aria-label="单元格呈现样式"
                    className={styles.boardSelect}
                    value={cellStyle}
                    onChange={(e) => setCellStyle(e.target.value as CellStyleMode)}
                  >
                    <option value="academic">单元格：学术最优高亮</option>
                    <option value="heatmap">单元格：列内热力色阶</option>
                    <option value="bars">单元格：内联数据条</option>
                  </select>
                  <select
                    id="studio-matrix-export-footer"
                    aria-label="底部来源栏"
                    className={styles.boardSelect}
                    value={footerMode}
                    onChange={(e) => setFooterMode(e.target.value as typeof footerMode)}
                  >
                    <option value="export-hide">底部来源栏：仅导出隐藏</option>
                    <option value="hidden">底部来源栏：全部隐藏</option>
                    <option value="show">底部来源栏：全部显示</option>
                  </select>
                  <select
                    id="studio-matrix-show-subtitle"
                    aria-label="副标题说明"
                    className={styles.boardSelect}
                    value={showSubtitle ? "show" : "hidden"}
                    onChange={(e) => setShowSubtitle(e.target.value === "show")}
                  >
                    <option value="show">副标题说明：显示</option>
                    <option value="hidden">副标题说明：全部隐藏</option>
                  </select>
                </div>
              </section>
            )}
          </div>
        )}

        {!collapsed && (
          <div
            id="studio-matrix-split-resizer"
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
          <section id="studio-matrix-preview" ref={previewRef} className={styles.aaCard} data-theme={theme} aria-label="多基准对比表预览">
            <style>{`#studio-matrix-preview .recharts-tooltip-cursor { display: none; }`}</style>
            <div className={`${styles.aaCardTabs} ${styles.studioPreviewTabs}`} role="tablist" data-export-exclude="true">
              {MATRIX_TABS.map(([id, label]) => (
                <button key={id} type="button" role="tab" id={`studio-matrix-tab-${id === "weighted-bar" ? "weighted" : id}`}
                  className={styles.tabBtn} aria-selected={viewMode === id} onClick={() => setViewMode(id)}>{label}</button>
              ))}
            </div>

            <div className={styles.cardHeader}>
              <div className={styles.cardTitleGroup}>
                <h2 className={styles.scoreTitle}><span aria-hidden="true" />{spec.title}</h2>
                {showSubtitle && <p className={styles.scoreCaption}>{spec.description}</p>}
              </div>
            </div>

            {viewMode === "table" ? (
              <div className={styles.paperTableWrap}>
                <table className={styles.paperTable}>
                  <thead>
                    <tr>
                      <th>模型 / 配置</th>
                      {spec.measures.map((m, idx) => (
                        <th key={idx}>
                          <div>{m.label}</div>
                          <small>{m.better === "higher" ? "↑ 越高越好" : "↓ 越低越好"}</small>
                        </th>
                      ))}
                      {showAverage && (
                        <th>
                          <div>加权综合分</div>
                          <small>{!isNormalizedWeighted ? "↑ 同单位加权" : "↑ 归一化加权(0-100)"}</small>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {weightedRows.map(({ row, originalIndex, weightedScore }) => {
                      const color = rowColors[originalIndex];
                      const isBestWeighted = weightedScore !== null && bestWeighted === weightedScore;
                      const isSecondWeighted = !isBestWeighted && weightedScore !== null && secondWeighted === weightedScore;
                      return (
                        <tr key={originalIndex}>
                          <td>
                            <div className={styles.paperModelCell}>
                              <span className={styles.paperAccentBar} style={{ backgroundColor: color }} />
                              <ProviderMark provider={row.provider} size={18} />
                              <div>
                                <strong>{row.name}</strong>
                                <span>{row.provider}</span>
                              </div>
                            </div>
                          </td>
                          {spec.measures.map((m, cIdx) => {
                            const val = row.values[cIdx];
                            const norm = normalizedByCol[cIdx][originalIndex] ?? null;
                            const isBest = val !== null && leaders[cIdx].best === val;
                            const isSecond = !isBest && val !== null && leaders[cIdx].second === val;
                            const formatted = formatCell(val, m.format);

                            if (cellStyle === "heatmap") {
                              return (
                                <td key={cIdx} style={heatmapCellStyle(norm, theme === "dark")}>
                                  {formatted}
                                </td>
                              );
                            }
                            if (cellStyle === "bars" && val !== null && norm !== null) {
                              return (
                                <td key={cIdx} className={isBest ? styles.paperBestCell : undefined}>
                                  <div className={styles.cellBarWrap}>
                                    <span>{formatted}</span>
                                    <span className={styles.cellBarTrack}>
                                      <span
                                        className={styles.cellBarFill}
                                        style={{ width: `${Math.max(8, Math.round(norm * 100))}%`, backgroundColor: color }}
                                      />
                                    </span>
                                  </div>
                                </td>
                              );
                            }
                            return (
                              <td
                                key={cIdx}
                                className={isBest ? styles.paperBestCell : isSecond ? styles.paperSecondCell : undefined}
                              >
                                {formatted}
                              </td>
                            );
                          })}
                          {showAverage && (
                            <td className={isBestWeighted ? styles.paperBestCell : isSecondWeighted ? styles.paperSecondCell : undefined}>
                              {formatCell(weightedScore, weightedFormat)}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : viewMode === "weighted-bar" ? (
              <div className={styles.chartBody}>
                <ScoreChart
                  models={weightedChartModels}
                  metric={!isNormalizedWeighted ? "加权综合分" : "归一化加权指数 (0–100)"}
                  selectedProvider={null}
                  plotId="studio-matrix-weighted-chart"
                  formatLabel={(value) => formatCell(value, weightedFormat)}
                  styleOptions={{
                    dark: theme === "dark",
                    orientation: weightedChartModels.length > 8 ? "horizontal" : "vertical",
                    barRadius: 4,
                    showGrid: true,
                  }}
                />
              </div>
            ) : viewMode === "group" ? (
              <div id="studio-matrix-model-group" className={styles.chartBody}>
                <MetricView spec={{ ...spec, kind: "group" }} rowColors={rowColors} />
              </div>
            ) : <div className={styles.chartBody}>
              {viewMode === "bench-group" && <MatrixBenchmarkGroupedView {...comparisonProps} />}
              {viewMode === "poster" && <MatrixMultiPanelPosterView {...comparisonProps} />}
              {viewMode === "dumbbell" && <MatrixDumbbellView {...comparisonProps} />}
              {viewMode === "winrate" && <MatrixWinRateMatrixView spec={spec} dark={theme === "dark"} rowColors={rowColors} />}
              {viewMode === "raw-stack" && <MatrixAaRawStackView key={presetId} spec={spec} dark={theme === "dark"} rowColors={rowColors} />}
              {viewMode === "stacked" && <MatrixStackedBreakdownView spec={spec} dark={theme === "dark"} rowColors={rowColors} weights={effectiveWeights} />}
              {viewMode === "radar" && <MatrixRadarView key={presetId} spec={spec} dark={theme === "dark"} rowColors={rowColors} />}
              {viewMode === "slope" && <MatrixSlopeRankView spec={spec} dark={theme === "dark"} rowColors={rowColors} />}
              {viewMode === "overlay-gain" && <MatrixOverlayGainView key={presetId} {...comparisonProps} />}
              {viewMode === "waterfall" && <MatrixWaterfallDeltaView key={presetId} spec={spec} dark={theme === "dark"} rowColors={rowColors} weights={effectiveWeights} />}
              {viewMode === "delta" && <MatrixDeltaBaselineView key={presetId} spec={spec} dark={theme === "dark"} rowColors={rowColors} />}
            </div>}

            {footerMode !== "hidden" && <div className={styles.cardFooter} data-export-exclude={footerMode === "export-hide" ? "true" : undefined}>
              <span>来源：{spec.source}</span>
              <span>
                {viewMode === "overlay-gain" ? "增益 Δ = 增强分 − 基础分 · 百分比差值以百分点计" : viewMode === "bench-group" ? "按基准并列对比 · 模型排榜工作台" : viewMode === "poster" ? "各分面使用独立原始刻度 · 模型排榜工作台" : viewMode === "dumbbell" ? "每项基准独立刻度并标注极差 Δ · 模型排榜工作台" : viewMode === "winrate" ? "按非平局共同基准计算两两胜率 · 模型排榜工作台" : viewMode === "stacked" ? "按方向归一化与正权重汇总能力构成 · 模型排榜工作台" : viewMode === "group" ? "按模型分组对比 · 模型排榜工作台" : viewMode === "radar" ? "各指标按优劣方向归一化 · 模型排榜工作台" : viewMode === "slope" ? "各列独立排名 · 模型排榜工作台" : viewMode === "delta" ? "差值按优劣方向计算 · 模型排榜工作台" : viewMode === "weighted-bar"
                  ? "按左侧基准权重实时汇总排名 · 模型排榜工作台"
                  : cellStyle === "heatmap"
                    ? "列内热力色阶（越深代表该项越优） · 模型排榜工作台"
                    : cellStyle === "bars"
                      ? "列内归一化数据条（按模型配色） · 模型排榜工作台"
                      : "粗体高亮为该列最优，下划线为次优 · 模型排榜工作台"}
              </span>
            </div>}
          </section>
        </div>
      </div>
    </>
  );
}
