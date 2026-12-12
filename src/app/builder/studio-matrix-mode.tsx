"use client";

import { type CSSProperties, type ReactNode, type Ref, useLayoutEffect, useRef, useState } from "react";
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
import { ModelAttributionMark, visibleBasePublishers } from "./model-attribution-mark";
import { resolveModelColorList, type ColorPaletteMode } from "./color-palette";
import { MatrixAaRawStackView, MatrixBenchmarkGroupedView, MatrixMultiPanelPosterView, MatrixRadarView, MatrixSlopeRankView, MatrixDeltaBaselineView } from "./studio-matrix-extra-views";
import { matrixRowLabels } from "./matrix-row-labels";
import { MatrixCoverageView, MatrixRankDistributionView } from "./studio-matrix-coverage";
import { MatrixSensitivityView } from "./studio-matrix-sensitivity";
import { navigateChartTabs } from "./chart-tab-navigation";
import { MatrixDumbbellView, MatrixStackedBreakdownView, MatrixWinRateMatrixView } from "./studio-advanced-comparisons";
import { useCustomProviders } from "./custom-logos";
import {
  MatrixDraftConflict, defaultMatrixAppearance, exportMatrixCsv, isMatrixEvaluationMeasure, listMatrixDocuments, loadSavedMatrix,
  parseMatrixCellEdit, readMatrixFile, saveSavedMatrix, serializeMatrixDraft,
  type MatrixAppearance, type MatrixDraft, type MatrixPosterSettings, type NewMatrixParticipant, type SavedMatrix,
} from "./matrix-store";
import { importedMatrixInfo, validateMatrixColumnNames } from "../../shared/matrix-import";
import { requestMatrixImport } from "./matrix-import-client";
import { artworkFor, checkArtworkImages, collectMatrixArtwork, MatrixArtworkContext, readMatrixArtwork } from "./matrix-artwork";
import { MatrixFileControls } from "./matrix-file-controls";
import { defaultMatrixPresentation, matrixThemes as MATRIX_THEMES, matrixViews as MATRIX_TABS, type MatrixPresentation } from "./matrix-presentation";
import { useMatrixRecovery } from "./matrix-recovery";
import { downloadJson } from "./download-json";
import { useStudioDrawer } from "./use-studio-drawer";
import { ModelCapsuleEditor } from "./model-capsule-editor";
import { modelColorOverride, useModelColors } from "./model-colors";
import { ModelLibraryPicker } from "./model-library-picker";
import { ProviderCapsuleField } from "./provider-capsule-picker";
import type { ModelPreset } from "./model-preset-entries";
import { ScoreChart } from "./score-chart";
import { defaultMeasureWeights, isScoreMeasure, computeWeightedRanking, normalizeColumn, toWeightedRankedModels, usesNormalizedWeightedScore } from "./weighted-ranking";
import { gainIssue, rawStackIssue } from "./matrix-chart-compatibility";
import { columnLeaders, matrixToMarkdown } from "./markdown-export";
import { MatrixOverlayGainView } from "./studio-overlay-views";
import { MatrixWaterfallDeltaView } from "./studio-publishing-views";
import { StudioColumnHeader, StudioHiddenRows, StudioRowVisibility } from "./studio-table-controls";
import { MAX_SPLIT_WIDTH, MIN_SPLIT_WIDTH, type useStudioSplitWidth } from "./use-studio-split";
import styles from "./builder.module.css";
import motion from "./motion.module.css";

interface MatrixPresetOption {
  id: string;
  label: string;
  spec: MetricChartSpec;
  separateDraft: boolean;
}

type MatrixTheme = MatrixPresentation["theme"];
type CellStyleMode = MatrixPresentation["cellStyle"];

const MATRIX_INSPECTOR_TABS = [["data", "数据表"], ["columns", "基准与权重"], ["style", "标题与样式"]] as const;

const MATRIX_PRESETS: readonly MatrixPresetOption[] = releasePresets
  .filter((item): item is typeof item & { spec: MetricChartSpec } => "measures" in item.spec)
  .map((item) => ({
    id: item.id,
    label: item.shortLabel,
    spec: item.spec,
    separateDraft: item.separateDraft === true,
  }));

function createDraft(spec: MetricChartSpec, presetId: string): MatrixDraft {
  return {
    spec: { ...spec, kind: "matrix" }, presetId, weights: defaultMeasureWeights(spec.measures),
    sortByWeighted: false, appearance: defaultMatrixAppearance,
  };
}

function indexAfterRemoval(index: number | null, removed: number): number | null {
  if (index === null || index === removed) return null;
  return index > removed ? index - 1 : index;
}

function migrateLegacyDraft(spec: MetricChartSpec, draftId: string | null): MatrixDraft {
  const matches = MATRIX_PRESETS.filter((item) => (draftId === null ? !item.separateDraft : item.id === draftId) &&
    item.spec.title === spec.title && item.spec.source === spec.source &&
    item.spec.referenceUrl === spec.referenceUrl &&
    item.spec.measures.length === spec.measures.length &&
    item.spec.measures.every((measure, index) => measure.label === spec.measures[index].label));
  const preset = matches.length === 1 ? matches[0] : undefined;
  const measures = spec.measures.map((measure, index) => {
    const role = preset?.spec.measures[index].role;
    return measure.role === undefined && role !== undefined ? { ...measure, role } : measure;
  });
  return createDraft({ ...spec, measures }, preset?.id ?? draftId ?? "custom-saved");
}

function readMatrixSlot(draftId: string | null): SavedMatrix {
  const fallback = MATRIX_PRESETS.find((item) => item.id === draftId) ?? MATRIX_PRESETS[0];
  const saved = loadSavedMatrix(createDraft(fallback.spec, fallback.id), draftId, (spec) => migrateLegacyDraft(spec, draftId));
  if (draftId !== null && saved.raw === null && saved.issue === null && !MATRIX_PRESETS.some(item => item.separateDraft && item.id === draftId)) {
    return { ...saved, issue: "此浏览器没有该矩阵作品，请选择已有作品或导入作品文件。" };
  }
  return saved;
}

interface MatrixWrite {
  draft: MatrixDraft;
  result: Promise<SavedMatrix>;
}

function readMatrixDirectory() {
  try {
    return { documents: listMatrixDocuments(), issue: null };
  } catch (error) {
    return { documents: [], issue: error instanceof Error ? error.message : String(error) };
  }
}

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

function MatrixTextInput({ id, label, list, value, onCommit }: {
  id: string;
  label: string;
  list?: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      id={id}
      aria-label={label}
      type="text"
      list={list}
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft === null) return;
        setDraft(null);
        if (draft.trim() !== value) onCommit(draft.trim());
      }}
    />
  );
}

function MatrixCellInput({
  id,
  label,
  value,
  format,
  onCommit,
}: {
  id: string;
  label: string;
  value: number | null | undefined;
  format: ValueFormat;
  onCommit: (next: number | null) => void;
}) {
  const normalized = value === undefined ? null : value;
  const [draft, setDraft] = useState<string | null>(null);
  const [issue, setIssue] = useState("");
  const issueId = `${id}-issue`;

  return <>
    <input
      id={id}
      aria-label={label}
      type="text"
      inputMode="decimal"
      value={draft ?? (normalized === null ? "" : String(normalized))}
      placeholder="—"
      aria-invalid={issue ? true : undefined}
      aria-describedby={issue ? issueId : undefined}
      onChange={event => { setDraft(event.target.value); setIssue(""); }}
      onBlur={() => {
        if (draft === null) return;
        setDraft(null);
        let parsed: number | null;
        try {
          parsed = parseMatrixCellEdit(draft, format);
        } catch (error) {
          setIssue(`旧值已保留。${error instanceof Error ? error.message : String(error)}`);
          return;
        }
        if (parsed !== normalized) onCommit(parsed);
      }}
    />
    {issue && <small id={issueId} className={styles.matrixCellIssue} role="alert">{issue}</small>}
  </>;
}

function MatrixColorInput({ rowIndex, name, color, baseColor, hasOverride, onCommit }: {
  rowIndex: number;
  name: string;
  color: string;
  baseColor: string;
  hasOverride: boolean;
  onCommit: (next: string | null) => Promise<boolean>;
}) {
  const [pending, setPending] = useState<{ value: string | null } | null>(null);
  const latest = useRef<typeof pending>(null);

  async function commit(value: string | null) {
    if (latest.current?.value === value) return;
    const edit = { value };
    latest.current = edit;
    setPending(edit);
    try {
      await onCommit(value);
    } finally {
      if (latest.current === edit) {
        latest.current = null;
        setPending(null);
      }
    }
  }

  return <>
    <input type="color" id={`studio-matrix-color-${rowIndex}`} aria-label={`${name} 自定义颜色`}
      value={pending === null ? color : pending.value ?? baseColor}
      onInput={event => { void commit(event.currentTarget.value); }} style={{ width: 32, padding: 1 }} />
    {(pending === null ? hasOverride : pending.value !== null) && (
      <button type="button" id={`studio-matrix-color-reset-${rowIndex}`} className={styles.chipBtn}
        aria-label={`重置 ${name} 颜色`} onClick={() => { void commit(null); }}><RotateCcw size={12} /></button>
    )}
  </>;
}

const matrixCapsulePrefix = "studio-matrix-capsules";

function MatrixCapsuleFields({ row, measures, formRef, saving, status, onSave, onChange }: {
  row: MetricRow;
  measures: readonly ChartMeasure[];
  formRef: Ref<HTMLFormElement>;
  saving: boolean;
  status: string;
  onSave: () => Promise<boolean>;
  onChange: () => void;
}) {
  return <form ref={formRef} id={`${matrixCapsulePrefix}-record`} className={styles.editorSection}
    onSubmit={event => { event.preventDefault(); void onSave(); }} onChange={onChange} onReset={onChange}>
    <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <div className={styles.metaGrid}>
        <label className={styles.field}>模型 / Agent 名称
          <input id={`${matrixCapsulePrefix}-name`} name="name" required maxLength={120} defaultValue={row.name} />
        </label>
        <div className={styles.field}>
          <label htmlFor={`${matrixCapsulePrefix}-provider`}>厂商</label>
          <ProviderCapsuleField id={`${matrixCapsulePrefix}-provider`} name="provider" required maxLength={60}
            defaultValue={row.provider} disabled={saving} onChange={onChange} />
        </div>
        {measures.map((measure, index) => {
          const date = measure.format === "date";
          const value = row.values[index];
          return <label key={index} className={styles.field}>{measure.label}
            <input id={`${matrixCapsulePrefix}-score-${index}`} name={`score-${index}`} type={date ? "date" : "number"}
              step={date ? undefined : "any"} placeholder="未测"
              defaultValue={value == null ? "" : date ? new Date(value).toISOString().split("T")[0] : value} />
          </label>;
        })}
      </div>
      <div className={styles.toolRow}>
        <button id={`${matrixCapsulePrefix}-save`} className={styles.presetApplyBtn} type="submit">
          {saving ? "保存中…" : "保存此模型"}
        </button>
        <button id={`${matrixCapsulePrefix}-discard`} className={styles.chipBtn} type="reset">放弃本行修改</button>
        {status && <small id={`${matrixCapsulePrefix}-status`} role="status">{status}</small>}
      </div>
    </fieldset>
  </form>;
}

export function StudioMatrixMode({ modeSwitch, split, initialView }: { modeSwitch: ReactNode; split: ReturnType<typeof useStudioSplitWidth>; initialView: "poster" | "table" }) {
  const [inspectorTab, setInspectorTab] = useState<typeof MATRIX_INSPECTOR_TABS[number][0]>("data");
  const customProviders = useCustomProviders();
  const { colors: savedModelColors, error: modelColorsError } = useModelColors();
  const [draftId, setDraftId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("matrix"));
  const [saved, setSaved] = useState(() => readMatrixSlot(draftId));
  const [directory, setDirectory] = useState(readMatrixDirectory);
  const documents = directory.documents;
  const savedRef = useRef(saved);
  const activeDraftId = useRef<string | null>(draftId);
  const writes = useRef(new Map<string | null, MatrixWrite>());
  const recovery = useMatrixRecovery();
  const [restoringDraft, setRestoringDraft] = useState<string | null>(null);
  const slotGeneration = useRef(0);
  const { spec, presetId, weights, sortByWeighted, appearance, artwork } = saved.draft;
  const { paletteMode, protagonistIndex, comparisonIndex, rowColorOverrides, posterSettings, participation, overlayPair } = appearance;
  const [conflict, setConflict] = useState(false);
  const [presentation, setPresentation] = useState(() => saved.draft.presentation ?? defaultMatrixPresentation(initialView));
  const presentationRef = useRef(presentation);
  const { viewMode, theme, cellStyle, showAverage, footerMode, showSubtitle } = presentation;
  const drawer = useStudioDrawer();
  const collapsed = drawer.collapsed;
  const [pasteOpen, setPasteOpen] = useState(false);
  const [modelLibOpen, setModelLibOpen] = useState(false);
  const [batchTableOpen, setBatchTableOpen] = useState(false);
  const [radarSelection, setRadarSelection] = useState<number[] | null>(null);
  const [selectedCapsuleRow, setSelectedCapsuleRow] = useState<number | null>(null);
  const capsuleFormRef = useRef<HTMLFormElement>(null);
  const capsuleSavingRef = useRef(false);
  const [capsuleSaving, setCapsuleSaving] = useState(false);
  const [capsuleStatus, setCapsuleStatus] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [keepPasteMeasures, setKeepPasteMeasures] = useState(true);
  const pasteRequest = useRef<AbortController | null>(null);
  const [pastePending, setPastePending] = useState(false);
  useLayoutEffect(() => () => {
    pasteRequest.current?.abort();
  }, [draftId, pasteOpen, pasteText, keepPasteMeasures]);
  const [matrixPasteWarnings, setMatrixPasteWarnings] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [copiedPng, setCopiedPng] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const previewRef = useRef<HTMLElement>(null);

  const activeTemplate = MATRIX_PRESETS.find((item) => item.id === draftId && item.separateDraft);
  const themeBg = MATRIX_THEMES.find((t) => t.id === theme)?.bg ?? "#ffffff";
  const visibleIndices = spec.rows.flatMap((row, index) => row.hidden ? [] : [index]);
  const visibleIndexByRow = new Map(visibleIndices.map((index, visibleIndex) => [index, visibleIndex]));
  const hiddenCount = spec.rows.length - visibleIndices.length;
  const visibleProtagonist = protagonistIndex === null ? null : visibleIndexByRow.get(protagonistIndex) ?? null;
  const visibleComparison = comparisonIndex === null ? null : visibleIndexByRow.get(comparisonIndex) ?? null;
  const rowLabels = matrixRowLabels(spec.rows);
  const previewLabels = visibleIndices.map(index => rowLabels[index]);
  const selectedRadarRows = radarSelection ?? spec.rows.slice(0, 5).map((_, index) => index);
  const visibleRadarRows = selectedRadarRows.flatMap(index => {
    const visibleIndex = visibleIndexByRow.get(index);
    return visibleIndex === undefined ? [] : [visibleIndex];
  });
  const previewSpec = { ...spec, rows: visibleIndices.map(index => spec.rows[index]) };
  const gainPair = overlayPair ?? { base: 0, enhanced: 1 };
  const chartIssue = viewMode === "overlay-gain" ? gainIssue(spec.measures, gainPair)
    : viewMode === "raw-stack" ? rawStackIssue(previewSpec, MATRIX_PRESETS.find(item => item.id === presetId)?.spec) : null;
  const visibleParticipation = Object.fromEntries(Object.entries(participation).map(([column, rows]) => [
    column, rows?.flatMap(index => {
      const visibleIndex = visibleIndexByRow.get(index);
      return visibleIndex === undefined ? [] : [visibleIndex];
    }),
  ]));
  // Positional color keys keep duplicate and editable model names independent.
  const colorTargets = spec.rows.map((row, index) => {
    const imported = artworkFor(artwork, row);
    return { provider: row.provider, name: row.name, colorKey: `row-${index}`,
      cardColor: imported ? imported.cardColor : modelColorOverride(row, savedModelColors), brandColor: imported?.color };
  });
  const highlightedNames = [protagonistIndex, comparisonIndex].map(index => index === null || !visibleIndexByRow.has(index) ? "" : colorTargets[index].colorKey);
  const providerColors = Object.fromEntries(Object.entries(customProviders).map(([name, entry]) => [name, entry.color]));
  const paletteNames = paletteMode === "duo" ? highlightedNames :
    paletteMode === "protagonist-brand" ? highlightedNames.filter(Boolean) : highlightedNames.slice(0, 1).filter(Boolean);
  const baseRowColors = resolveModelColorList(colorTargets, paletteMode, {}, providerColors, paletteNames, theme === "dark");
  const rowColors = baseRowColors.map((color, index) => rowColorOverrides[`row-${index}`] ?? color);
  const previewRowColors = visibleIndices.map(index => rowColors[index]);
  const comparisonProps = { spec: previewSpec, dark: theme === "dark", rowColors: previewRowColors,
    protagonistIndex: visibleProtagonist, comparisonIndex: visibleComparison };
  const effectiveWeights = spec.measures.map((measure, idx) => isScoreMeasure(measure) ? (weights[idx] ?? 50) : 0);
  const hasMetadata = spec.measures.some(measure => !isScoreMeasure(measure));
  const displayAverage = showAverage && !hasMetadata;
  const totalWeight = effectiveWeights.reduce((sum, value) => sum + value, 0);
  const isNormalizedWeighted = usesNormalizedWeightedScore(spec.measures, effectiveWeights);
  const weightedFormat: ValueFormat = isNormalizedWeighted ? "number" : (spec.measures.find((_, idx) => effectiveWeights[idx] > 0)?.format ?? "number");

  function displaySaved(next: SavedMatrix) {
    savedRef.current = next;
    setSaved(next);
  }

  function currentDraft() {
    return writes.current.get(activeDraftId.current)?.draft ?? savedRef.current.draft;
  }

  function updatePresentation(patch: Partial<MatrixPresentation>) {
    const next = { ...presentationRef.current, ...patch };
    presentationRef.current = next;
    setPresentation(next);
    const id = activeDraftId.current;
    if (id?.startsWith("work-")) void commitDraft({ ...currentDraft(), presentation: next });
  }

  function exportDraft(): MatrixDraft {
    if (savedRef.current.issue) throw new Error("本地草稿无法读取，请先下载原稿。");
    const draft = currentDraft();
    return { ...draft, presentation: presentationRef.current,
      artwork: readMatrixArtwork(collectMatrixArtwork(draft.spec.rows, draft.artwork,
        row => modelColorOverride(row, savedModelColors), visibleBasePublishers)) };
  }

  async function commitDraft(next: MatrixDraft) {
    const slot = activeDraftId.current;
    const recoveryText = serializeMatrixDraft({ ...next, presentation: presentationRef.current });
    const base = writes.current.get(slot)?.result ?? Promise.resolve(savedRef.current);
    const result = base.then((current) => {
      if (current.issue !== null) throw new Error(current.issue);
      return saveSavedMatrix(next, slot, current.raw);
    });
    writes.current.set(slot, { draft: next, result });
    try {
      const stored = await result;
      if (activeDraftId.current !== slot) return false;
      displaySaved(stored);
      if (writes.current.get(slot)?.result === result) {
        setError("");
        setConflict(false);
      }
      return true;
    } catch (issue) {
      if (writes.current.get(slot)?.result === result) {
        recovery.keep(next.spec.title, recoveryText);
        if (activeDraftId.current === slot) {
          setConflict(issue instanceof MatrixDraftConflict);
          setError(issue instanceof Error ? issue.message : String(issue));
        }
      }
      return false;
    } finally {
      if (writes.current.get(slot)?.result === result) writes.current.delete(slot);
    }
  }

  function commitSpec(updater: (current: MetricChartSpec) => MetricChartSpec) {
    const current = currentDraft();
    return commitDraft({ ...current, spec: updater(current.spec) });
  }

  function updateAppearance(patch: Partial<MatrixAppearance>) {
    const current = currentDraft();
    return commitDraft({ ...current, appearance: { ...current.appearance, ...patch } });
  }

  function selectHighlight(role: "protagonistIndex" | "comparisonIndex", value: string) {
    const index = value === "" ? null : Number(value);
    const other = role === "protagonistIndex" ? "comparisonIndex" : "protagonistIndex";
    const current = currentDraft();
    if (index !== null && index === current.appearance[other]) return;
    updateAppearance({ [role]: index });
  }

  function savePosterSettings(patch: Partial<MatrixPosterSettings>) {
    const { posterSettings } = currentDraft().appearance;
    updateAppearance({ posterSettings: { ...posterSettings, ...patch } });
  }

  function editableParticipationDraft(metricIndex: number): MatrixDraft | null {
    const current = currentDraft();
    if (!spec.measures[metricIndex] || current.spec.measures !== spec.measures ||
        current.spec.rows.length !== spec.rows.length) {
      setError("指标列或模型行正在更新。请等待对比表更新后，再编辑。");
      return null;
    }
    return current;
  }

  async function saveMetricParticipation(metricIndex: number, rowIndices: readonly number[] | null): Promise<boolean> {
    const current = editableParticipationDraft(metricIndex);
    if (current === null) return false;
    const next = { ...current.appearance.participation };
    if (rowIndices === null) delete next[metricIndex];
    else {
      const hiddenParticipants = (next[metricIndex] ?? current.spec.rows.map((_, index) => index))
        .filter(index => current.spec.rows[index].hidden);
      next[metricIndex] = [...rowIndices.map(index => visibleIndices[index]), ...hiddenParticipants];
    }
    return updateAppearance({ participation: next });
  }

  async function addMetricParticipant(metricIndex: number, participant: NewMatrixParticipant): Promise<boolean> {
    const current = editableParticipationDraft(metricIndex);
    if (current === null) return false;
    const { rows, measures } = current.spec;
    const name = participant.name.trim();
    const provider = participant.provider.trim();
    if (!name || !provider) {
      setError("请输入模型或 Agent 的名称与厂商。");
      return false;
    }
    if (rows.some(row => row.name.trim().toLowerCase() === name.toLowerCase() &&
        row.provider.trim().toLowerCase() === provider.toLowerCase())) {
      setError(`「${name}」已在矩阵中，请通过已有条目选入参评名单。`);
      return false;
    }
    const values = measures.map((_, index) => index === metricIndex ? participant.score : null);
    const row = { name, provider, group: provider, values, publicApi: null };
    const all = rows.map((_, index) => index);
    const next = { ...current.appearance.participation };
    measures.forEach((_, index) => {
      const selected = next[index];
      if (index === metricIndex) {
        if (selected !== undefined) next[index] = [...selected, rows.length];
      } else if (selected === undefined) {
        next[index] = all;
      }
    });
    return commitDraft({
      ...current,
      spec: { ...current.spec, rows: [...rows, row] },
      appearance: { ...current.appearance, participation: next },
    });
  }

  function setRowColor(index: number, value: string | null) {
    const current = currentDraft();
    if (current.spec.measures !== spec.measures || current.spec.rows.length !== spec.rows.length || !spec.rows[index]) {
      setError("对比表结构正在更新。请等待对比表更新后，再编辑模型颜色。");
      return Promise.resolve(false);
    }
    const next = { ...current.appearance.rowColorOverrides };
    if (value === null) delete next[`row-${index}`];
    else next[`row-${index}`] = value;
    return updateAppearance({ rowColorOverrides: next });
  }

  function openMatrix(id: string | null) {
    slotGeneration.current++;
    setSelectedCapsuleRow(null);
    setRadarSelection(null);
    setKeepPasteMeasures(true);
    setMatrixPasteWarnings([]);
    const url = new URL(window.location.href);
    if (id === null) url.searchParams.delete("matrix");
    else url.searchParams.set("matrix", id);
    window.history.replaceState(window.history.state, "", url);
    activeDraftId.current = id;
    setDraftId(id);
    const next = readMatrixSlot(id);
    displaySaved(next);
    setError("");
    setConflict(false);
    setNotice("");
    presentationRef.current = next.draft.presentation ?? defaultMatrixPresentation("table");
    setPresentation(presentationRef.current);
  }

  function refreshDocuments() {
    setDirectory(readMatrixDirectory());
  }

  async function createDocument(draft: MatrixDraft): Promise<boolean> {
    const id = `work-${crypto.randomUUID()}`;
    const generation = slotGeneration.current;
    await saveSavedMatrix(draft, id, null);
    if (slotGeneration.current === generation) openMatrix(id);
    refreshDocuments();
    return true;
  }

  async function restoreMatrixCopy(text: string) {
    setRestoringDraft(text);
    setError("");
    try {
      const draft = readMatrixFile(text);
      if (draft.artwork) await checkArtworkImages(draft.artwork);
      if (await createDocument(draft)) recovery.discard(text);
    } catch (error) {
      setError(`无法保存待恢复的矩阵副本。${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setRestoringDraft(null);
    }
  }

  async function applyMatrixPreset(id: string) {
    const found = MATRIX_PRESETS.find((item) => item.id === id);
    if (!found || !await commitDraft(createDraft(found.spec, found.id))) return;
    setSelectedCapsuleRow(null);
    setRadarSelection(null);
    setMatrixPasteWarnings([]);
    setNotice("");
    if (found.separateDraft) updatePresentation({ viewMode: "table" });
    if (found.id === "release-pass1-vs-cons") updatePresentation({ viewMode: "overlay-gain" });
    if (found.spec.kind === "stack") updatePresentation({ viewMode: "raw-stack" });
  }

  function loadPreset(id: string) {
    if (id === "return-to-main") {
      openMatrix(null);
      return;
    }
    const template = MATRIX_PRESETS.find((item) => item.id === id && item.separateDraft);
    if (template) {
      openMatrix(template.id);
      return;
    }
    applyMatrixPreset(id);
  }

  async function createBlankTable() {
    const next: MetricChartSpec = {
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
    };
    try {
      await createDocument(createDraft(next, "custom-blank"));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  async function applyPaste() {
    if (pasteRequest.current) return;
    const controller = new AbortController();
    pasteRequest.current = controller;
    setPastePending(true);
    const generation = slotGeneration.current;
    const draft = currentDraft();
    const isCurrent = () => !controller.signal.aborted && slotGeneration.current === generation;
    setError("");
    setNotice("");
    setMatrixPasteWarnings([]);
    try {
      const parsed = await requestMatrixImport(keepPasteMeasures
        ? { rawText: pasteText, measures: draft.spec.measures, weights: draft.weights }
        : { rawText: pasteText }, controller.signal);
      if (!isCurrent()) return;
      if (currentDraft() !== draft) {
        setNotice("解析期间对比表已修改，未替换数据。请核对后重新导入。");
        return;
      }
      const next = { ...importedMatrixInfo, measures: parsed.measures, rows: parsed.rows };
      const replacement = { ...createDraft(next, "custom-saved"), weights: parsed.weights };
      if (!await commitDraft(replacement) || !isCurrent() || currentDraft() !== replacement) return;
      setSelectedCapsuleRow(null);
      setRadarSelection(null);
      updatePresentation({ viewMode: presentationRef.current.viewMode === "poster" ? "poster" : "table" });
      const retained = parsed.retainedColumns > 0 ? `已保留 ${parsed.retainedColumns} 列同名指标的设置。` : "";
      setMatrixPasteWarnings(parsed.warnings);
      setNotice(`已保存 ${parsed.rows.length} 行 × ${parsed.measures.length} 列基准数据。${retained}`);
      setKeepPasteMeasures(true);
      setPasteText("");
      setPasteOpen(false);
    } catch (issue) {
      if (isCurrent()) setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      pasteRequest.current = null;
      setPastePending(false);
    }
  }

  async function updateMeasure(index: number, patch: Partial<ChartMeasure>) {
    const current = currentDraft();
    const measures = current.spec.measures.map((m, idx) => idx === index ? { ...m, ...patch } : m);
    const poster = current.appearance.posterSettings;
    const nextPoster = poster.overviewMetricIndex === index && !isMatrixEvaluationMeasure(measures[index])
      ? { ...poster, overviewMetricIndex: null }
      : poster;
    const previousPresentation = presentationRef.current;
    const { sensitivity } = previousPresentation;
    const oldLabel = current.spec.measures[index].label;
    const newLabel = measures[index].label;
    const nextPresentation = oldLabel !== newLabel && sensitivity &&
      (sensitivity.metricA === oldLabel || sensitivity.metricB === oldLabel)
      ? {
          ...previousPresentation,
          sensitivity: {
            ...sensitivity,
            metricA: sensitivity.metricA === oldLabel ? newLabel : sensitivity.metricA,
            metricB: sensitivity.metricB === oldLabel ? newLabel : sensitivity.metricB,
          },
        }
      : previousPresentation;
    const renamedSensitivity = nextPresentation !== previousPresentation;
    if (renamedSensitivity) presentationRef.current = nextPresentation;
    const saved = await commitDraft({
      ...current,
      spec: { ...current.spec, measures },
      appearance: { ...current.appearance, posterSettings: nextPoster },
      ...(renamedSensitivity ? { presentation: nextPresentation } : {}),
    });
    if (renamedSensitivity && presentationRef.current === nextPresentation) {
      if (!saved) presentationRef.current = savedRef.current.draft.presentation ?? previousPresentation;
      setPresentation(presentationRef.current);
    }
  }

  function editMeasureLabel(index: number, label: string): string | null {
    const measures = currentDraft().spec.measures;
    if (measures[index].label === label) return null;
    try {
      validateMatrixColumnNames(measures.map((measure, column) => column === index ? label : measure.label), 1);
    } catch (issue) {
      if (issue instanceof TypeError) return issue.message;
      throw issue;
    }
    updateMeasure(index, { label });
    return null;
  }

  function addMeasure() {
    const current = currentDraft();
    const labels = new Set(current.spec.measures.map(({ label }) => label));
    let index = current.spec.measures.length + 1;
    while (labels.has(`新基准 ${index}`)) index += 1;
    const measure: ChartMeasure = { label: `新基准 ${index}`, format: "percent", better: "higher", scale: "linear", reversed: false };
    commitDraft({
      ...current,
      spec: {
        ...current.spec,
        measures: [...current.spec.measures, measure],
        rows: current.spec.rows.map((row) => ({ ...row, values: [...row.values, null] })),
      },
      weights: [...current.weights, ...defaultMeasureWeights([measure])],
    });
  }

  function removeMeasure(index: number) {
    const current = currentDraft();
    if (current.spec.measures !== spec.measures) {
      setError("指标列正在更新。请等待对比表更新后，再删除指标列。");
      return;
    }
    if (current.spec.measures.length <= 1) {
      setError("对比表至少需要保留 1 列基准。");
      return;
    }
    const pair = current.appearance.overlayPair;
    const base = indexAfterRemoval(pair?.base ?? null, index);
    const enhanced = indexAfterRemoval(pair?.enhanced ?? null, index);
    commitDraft({
      ...current,
      spec: {
        ...current.spec,
        measures: current.spec.measures.filter((_, idx) => idx !== index),
        rows: current.spec.rows.map((row) => ({ ...row, values: row.values.filter((_, idx) => idx !== index) })),
      },
      weights: current.weights.filter((_, idx) => idx !== index),
      appearance: {
        ...current.appearance,
        overlayPair: base === null || enhanced === null ? undefined : { base, enhanced },
        participation: Object.fromEntries(Object.entries(current.appearance.participation).flatMap(([key, rows]) => {
          const nextIndex = indexAfterRemoval(Number(key), index);
          return nextIndex === null || rows === undefined ? [] : [[nextIndex, rows]];
        })),
        posterSettings: {
          ...current.appearance.posterSettings,
          overviewMetricIndex: indexAfterRemoval(current.appearance.posterSettings.overviewMetricIndex, index),
        },
      },
    });
  }

  function updateWeight(index: number, value: number) {
    const current = currentDraft();
    commitDraft({ ...current, weights: current.weights.map((weight, idx) => idx === index ? value : weight) });
  }

  function resetWeights() {
    const current = currentDraft();
    commitDraft({ ...current, weights: defaultMeasureWeights(current.spec.measures) });
  }

  function updateRow(rowIndex: number, patch: Partial<MetricRow>) {
    const current = currentDraft();
    if (current.spec.measures !== spec.measures || current.spec.rows.length !== spec.rows.length || !spec.rows[rowIndex]) {
      setError("对比表结构正在更新。请等待对比表更新后，再编辑模型。");
      return Promise.resolve(false);
    }
    return commitSpec(snapshot => ({
      ...snapshot,
      rows: snapshot.rows.map((row, index) => index === rowIndex ? { ...row, ...patch } : row),
    }));
  }

  async function saveCapsuleRow(): Promise<boolean> {
    if (capsuleSavingRef.current) return false;
    const form = capsuleFormRef.current;
    if (selectedCapsuleRow === null || !form) return true;
    const row = spec.rows[selectedCapsuleRow];
    if (!row) return false;
    const inputs = Array.from(form.elements).filter((field): field is HTMLInputElement => field instanceof HTMLInputElement);
    if (!inputs.some(field => field.value !== field.defaultValue || field.validity.badInput)) return true;
    const fields = new FormData(form);
    const name = String(fields.get("name") ?? "").trim();
    const provider = String(fields.get("provider") ?? "").trim();
    if (!form.reportValidity() || !name || !provider) {
      setCapsuleStatus("请检查名称、厂商和分数，或放弃本行修改后继续。");
      return false;
    }
    const values = spec.measures.map((_, index) => {
      const field = form.elements.namedItem(`score-${index}`);
      if (!(field instanceof HTMLInputElement)) throw new TypeError("模型卡缺少分数字段。");
      if (field.value === field.defaultValue) return row.values[index] ?? null;
      return field.value === "" ? null : field.valueAsNumber;
    });
    capsuleSavingRef.current = true;
    setCapsuleSaving(true);
    try {
      const saved = await updateRow(selectedCapsuleRow, { name, provider, group: provider === row.provider ? row.group : provider, values });
      setCapsuleStatus(saved ? "已保存" : "保存未成功，修改仍在此处。可重试，或放弃本行修改后继续。");
      return saved;
    } finally {
      capsuleSavingRef.current = false;
      setCapsuleSaving(false);
    }
  }

  async function selectCapsuleRow(key: string) {
    const next = Number(key);
    if (next === selectedCapsuleRow || !await saveCapsuleRow()) return;
    setCapsuleStatus("");
    setSelectedCapsuleRow(next);
  }

  async function updateCellValue(metricIndex: number, rowIndex: number, score: number | null): Promise<boolean> {
    const current = editableParticipationDraft(metricIndex);
    if (current === null) return false;
    if (!current.spec.rows[rowIndex]) {
      setError("模型行已不存在，请确认当前对比表后再编辑分数。");
      return false;
    }
    return commitDraft({
      ...current,
      spec: {
        ...current.spec,
        rows: current.spec.rows.map((row, index) => index === rowIndex
          ? { ...row, values: row.values.map((value, column) => column === metricIndex ? score : value) }
          : row),
      },
    });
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

  function addPresetModel({ name, provider }: ModelPreset) {
    commitSpec((current) => ({
      ...current,
      rows: [...current.rows, { name, provider, group: provider, values: current.measures.map(() => null), publicApi: null }],
    }));
  }

  async function removeRow(index: number) {
    const current = currentDraft();
    if (current.spec.measures !== spec.measures || current.spec.rows.length !== spec.rows.length) {
      setError("对比表结构正在更新。请等待对比表更新后，再删除模型行。");
      return;
    }
    if (current.spec.rows.length <= 1) {
      setError("对比表至少需要保留 1 行模型。");
      return;
    }
    setError("");
    const { appearance } = current;
    const rowColorOverrides = Object.fromEntries(
      Object.entries(appearance.rowColorOverrides).flatMap(([key, color]) => {
        const nextIndex = indexAfterRemoval(Number(key.slice(4)), index);
        return nextIndex === null ? [] : [[`row-${nextIndex}`, color]];
      }),
    );
    const removed = await commitDraft({
      ...current,
      spec: { ...current.spec, rows: current.spec.rows.filter((_, idx) => idx !== index) },
      appearance: {
        ...appearance, rowColorOverrides,
        participation: Object.fromEntries(Object.entries(appearance.participation).flatMap(([metricIndex, rows]) => {
          if (rows === undefined) return [];
          const remaining = rows.flatMap(rowIndex => {
            const nextIndex = indexAfterRemoval(rowIndex, index);
            return nextIndex === null ? [] : [nextIndex];
          });
          return [[metricIndex, remaining]];
        })),
        protagonistIndex: indexAfterRemoval(appearance.protagonistIndex, index),
        comparisonIndex: indexAfterRemoval(appearance.comparisonIndex, index),
      },
    });
    if (removed) setRadarSelection(previous => (previous ?? selectedRadarRows).flatMap(rowIndex => {
      const remaining = indexAfterRemoval(rowIndex, index);
      return remaining === null ? [] : [remaining];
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
      await navigator.clipboard.writeText(matrixToMarkdown(previewSpec, weightedRows, displayAverage, weightedFormat));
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
    const csv = exportMatrixCsv(previewSpec, effectiveWeights, viewMode === "weighted-bar" ? rankedRows : weightedRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${spec.title.slice(0, 24) || "comparison-table"}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const leaders = spec.measures.map((m, idx) => columnLeaders(previewSpec.rows, idx, m.better));
  const normalizedByCol = spec.measures.map((m, idx) => normalizeColumn(previewSpec.rows, idx, m.better));
  const completeOnly = saved.draft.completeOnly === true;
  const weightedRows = computeWeightedRanking(previewSpec.rows, spec.measures, effectiveWeights, sortByWeighted, completeOnly);
  const rankedRows = (sortByWeighted ? weightedRows : computeWeightedRanking(previewSpec.rows, spec.measures, effectiveWeights, true, completeOnly))
    .filter(item => item.weightedScore !== null);
  const weightedChartModels = toWeightedRankedModels(rankedRows).map((model, i) => ({
    ...model, color: previewRowColors[rankedRows[i].originalIndex], scoreNote: ` · ${rankedRows[i].measured}/${rankedRows[i].possible}`,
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
            onClick={() => drawer.toggle(previewRef)}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            <span className={styles.mobileDrawerLabel}>{collapsed ? "编辑" : "预览"}</span>
          </button>
          {modeSwitch}
          <select id="studio-matrix-document" aria-label="打开矩阵作品" className={styles.boardSelect}
            value={draftId ?? ""} onFocus={refreshDocuments} onPointerDown={refreshDocuments}
            onChange={(event) => openMatrix(event.target.value || null)}>
            <option value="">{draftId === null ? spec.title : documents.find((item) => item.id === "")?.title ?? "主对比表"}</option>
            {documents.filter((item) => item.id !== "").map((item) => (
              <option key={item.id} value={item.id}>{item.id === draftId ? spec.title : item.title}</option>
            ))}
            {draftId !== null && !documents.some((item) => item.id === draftId) && <option value={draftId}>{spec.title}</option>}
          </select>
          <select
            id="studio-matrix-preset-select"
            aria-label="选择论文发布对比表预设"
            className={styles.boardSelect}
            value={presetId}
            onChange={(event) => loadPreset(event.target.value)}
          >
            {MATRIX_PRESETS.map((item) => (
              <option key={item.id} value={item.id} disabled={activeTemplate !== undefined && !item.separateDraft}>
                预设：{item.label}（{item.spec.rows.length}×{item.spec.measures.length}）
              </option>
            ))}
            {activeTemplate && <option value="return-to-main">返回主对比表</option>}
            {presetId === "custom-saved" && <option value="custom-saved">已保存的自定义表</option>}
            {presetId === "custom-blank" && <option value="custom-blank">空白自定义对比表</option>}
          </select>
          <button type="button" id="studio-matrix-reset-preset" className={styles.chipBtn}
            onClick={() => applyMatrixPreset(activeTemplate?.id ?? (presetId.startsWith("custom-") ? MATRIX_PRESETS[0].id : presetId))}>
            <RotateCcw size={13} /> 重置
          </button>
          <button type="button" id="studio-matrix-new" className={styles.chipBtn} onClick={createBlankTable}>
            <Plus size={13} /> 新建
          </button>
        </div>
        <div className={styles.toolRow}>
          <MatrixFileControls draftForExport={exportDraft} createCopy={createDocument} onError={setError} />
          <button type="button" id="studio-matrix-export-csv" className={styles.iconBtn} onClick={handleExportCsv}>
            <Download size={14} /> CSV
          </button>
          <button type="button" id="studio-matrix-copy-md" aria-label="复制 Markdown" className={styles.iconBtn} onClick={copyMarkdown}>
            {copiedMarkdown ? <Check size={14} /> : <ClipboardCopy size={14} />}
            {copiedMarkdown ? "已复制 Markdown" : "Markdown"}
          </button>
          <button type="button" id="studio-matrix-copy-png" className={styles.iconBtn} onClick={handleCopyPng} disabled={exporting || Boolean(chartIssue)}>
            {copiedPng ? <Check size={14} /> : <ClipboardCopy size={14} />}
            {copiedPng ? "已复制" : "复制图片"}
          </button>
          <button type="button" id="studio-matrix-export-png" className={styles.presetApplyBtn} onClick={savePng} disabled={exporting || Boolean(chartIssue)}>
            <ImageDown size={14} /> {exporting ? "导出中…" : "导出 PNG"}
          </button>
        </div>
      </div>

      {error && <p id="studio-matrix-error" className={styles.error} role="alert">{error}</p>}
      {directory.issue && <p className={styles.error} role="alert">读取矩阵作品列表失败。{directory.issue}</p>}
      {modelColorsError && <p id="studio-matrix-model-colors-error" className={styles.error} role="alert">{modelColorsError}</p>}
      {conflict && (
        <button type="button" id="studio-matrix-reload-draft" className={styles.chipBtn} onClick={() => openMatrix(draftId)}>
          读取最新草稿
        </button>
      )}
      {recovery.issue && <p className={styles.error} role="alert">{recovery.issue}</p>}
      {recovery.files.map((file, index) => (
        <div key={index} className={styles.error}>
          <span>「{file.title}」有待保存的更改。</span>
          <button type="button" id={`studio-matrix-export-unsaved-${index}`} className={styles.chipBtn}
            onClick={() => downloadJson(file.text, "matrix-draft-unsaved.json")}>
            下载未保存稿
          </button>
          <button type="button" id={`studio-matrix-restore-unsaved-${index}`} className={styles.chipBtn}
            disabled={restoringDraft !== null} onClick={() => void restoreMatrixCopy(file.text)}>
            {restoringDraft === file.text ? "正在保存…" : "保存为独立副本"}
          </button>
          <button type="button" className={styles.chipBtn} disabled={restoringDraft !== null}
            onClick={() => recovery.discard(file.text)}>
            清除待保存稿
          </button>
        </div>
      ))}
      {saved.issue !== null && (
        <div className={styles.error} role="alert">
          <p>本地草稿无法读取，原稿已保留。{saved.issue}</p>
          {saved.raw !== null && <button type="button" id="studio-matrix-export-recovery" className={styles.chipBtn}
            onClick={() => { if (saved.raw !== null) downloadJson(saved.raw, "matrix-draft-recovery.json"); }}>
            下载原稿
          </button>}
        </div>
      )}
      {notice && (
        <div className={styles.notice}>
          <span>{notice}</span>
          {matrixPasteWarnings.length > 0 && <details id="studio-matrix-paste-warnings">
            <summary>{matrixPasteWarnings.length} 条粘贴提示</summary>
            <ul>{matrixPasteWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
          </details>}
          <button type="button" className={styles.chipBtn} onClick={() => setNotice("")}>知道了</button>
        </div>
      )}

      <div
        className={`${styles.studioGrid} ${motion.panelSwitch} ${collapsed ? styles.studioGridCollapsed : ""}`}
        style={!collapsed ? ({ "--studio-left-width": `${split.width}px` } as CSSProperties) : undefined}
      >
        {!collapsed && (
          <div className={`${styles.studioEditorPane} ${motion.detailReveal}`} onFocusCapture={drawer.remember}>
            <div className={styles.studioInspectorTabs} role="tablist" aria-label="对比表编辑面板">
              {MATRIX_INSPECTOR_TABS.map(([id, label]) => (
                <button key={id} id={`studio-matrix-inspector-${id}`} type="button" role="tab" className={motion.interactivePill}
                  aria-selected={inspectorTab === id} onClick={() => setInspectorTab(id)}>{label}</button>
              ))}
            </div>
            {inspectorTab === "data" && (
              <section className={`${styles.editorSection} ${motion.panelSwitch}`}>
                <div className={styles.editorActionHeader}>
                  <h3>数据表 · {spec.rows.length} 行</h3>
                  <div className={styles.toolRow}>
                    <StudioHiddenRows id="studio-matrix-show-all" count={hiddenCount} onShowAll={() => commitSpec(current => ({
                      ...current, rows: current.rows.map(row => row.hidden ? { ...row, hidden: undefined } : row),
                    }))} />
                    <button type="button" id="studio-matrix-edit-models" className={styles.presetApplyBtn}
                      aria-haspopup="dialog" onClick={() => { setCapsuleStatus(""); setSelectedCapsuleRow(0); }}>编辑模型 / Agent</button>
                    <button type="button" id="studio-matrix-toggle-batch-table" className={styles.chipBtn}
                      aria-expanded={batchTableOpen} aria-controls={batchTableOpen ? "studio-matrix-batch-table" : undefined}
                      onClick={() => setBatchTableOpen(open => !open)}>
                      {batchTableOpen ? "收起批量表格" : "批量表格"}
                    </button>
                    <button type="button" id="studio-matrix-add-row" className={styles.chipBtn} onClick={addRow}>
                      <Plus size={13} /> 添加模型行
                    </button>
                    <button type="button" id="studio-matrix-open-model-library" className={styles.chipBtn} onClick={() => setModelLibOpen(true)}>
                      模型库
                    </button>
                    <button type="button" id="studio-matrix-toggle-paste" className={styles.chipBtn} aria-expanded={pasteOpen} onClick={() => setPasteOpen((o) => !o)}>
                      <ClipboardPaste size={13} /> {pasteOpen ? "收起粘贴" : "批量粘贴"}
                    </button>
                  </div>
                </div>
                {pasteOpen && (
                  <div className={`${motion.stackedContent} ${motion.detailReveal}`}>
                    <textarea
                      id="studio-matrix-paste-input"
                      className={styles.pasteBox}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder={"直接粘贴论文表格或 Excel（首行为表头，如：模型, 厂商, AIME 2025, GPQA, SWE-bench）"}
                    />
                    <div className={styles.toolRow}>
                      <label className={styles.chipBtn}>
                        <input id="studio-matrix-paste-keep-measures" type="checkbox" checked={keepPasteMeasures}
                          onChange={event => setKeepPasteMeasures(event.target.checked)} /> 保留同名指标的单位、方向和权重
                      </label>
                      <button type="button" id="studio-matrix-paste-apply" className={styles.presetApplyBtn} onClick={applyPaste} disabled={pastePending}>
                        {pastePending ? "正在导入…" : "解析并替换当前对比表"}
                      </button>
                    </div>
                    <small>表头明示的列设置优先。其余列按勾选项沿用同名设置，或按列名和数值识别，计分列默认权重 50。</small>
                  </div>
                )}
                {batchTableOpen && <div id="studio-matrix-batch-table" className={`${styles.editorTableWrap} ${motion.detailReveal}`}>
                  <table className={styles.editorTable}>
                    <thead>
                      <tr>
                        <th style={{ width: 32 }} scope="col">显示</th>
                        <th style={{ minWidth: 175, width: 185 }}>模型 / 对象</th>
                        <th style={{ minWidth: 112 }}>厂商</th>
                        <th style={{ width: 44, minWidth: 44 }}>配色</th>
                        {spec.measures.map((m, idx) => (
                          <th key={idx} style={{ minWidth: 78 }} scope="col">
                            <StudioColumnHeader id={`studio-matrix-benchmark-header-${idx}`} label={`第 ${idx + 1} 列基准名`}
                              value={m.label} maxLength={60} onEdit={label => editMeasureLabel(idx, label)} />
                          </th>
                        ))}
                        <th style={{ width: 40 }}>删</th>
                      </tr>
                    </thead>
                    <tbody>
                      {spec.rows.map((row, rIdx) => (
                        <tr key={rIdx} data-studio-row-hidden={row.hidden || undefined}>
                          <td style={{ textAlign: "center" }}>
                            <StudioRowVisibility testId={`studio-matrix-model-visibility-${rIdx}`} name={row.name}
                              hidden={Boolean(row.hidden)} onToggle={() => updateRow(rIdx, { hidden: row.hidden ? undefined : true })} />
                          </td>
                          <td>
                            <MatrixTextInput id={`studio-matrix-model-name-${rIdx}`} label={`第 ${rIdx + 1} 行模型名称`}
                              value={row.name} onCommit={(name) => updateRow(rIdx, { name })} />
                          </td>
                          <td>
                            <ProviderCapsuleField id={`studio-matrix-provider-${rIdx}`}
                              ariaLabel={`第 ${rIdx + 1} 行厂商`} defaultValue={row.provider} required maxLength={60} compact
                              onCommit={provider => {
                                const name = provider.trim();
                                if (name !== currentDraft().spec.rows[rIdx]?.provider) {
                                  void updateRow(rIdx, { provider: name, group: name });
                                }
                              }} />
                          </td>
                          <td>
                            <MatrixColorInput key={draftId ?? presetId} rowIndex={rIdx} name={row.name}
                              color={rowColors[rIdx]} baseColor={baseRowColors[rIdx]} hasOverride={rowColorOverrides[`row-${rIdx}`] !== undefined}
                              onCommit={value => setRowColor(rIdx, value)} />
                          </td>
                          {spec.measures.map((measure, cIdx) => (
                            <td key={cIdx}>
                              <MatrixCellInput
                                id={`studio-matrix-score-${rIdx}-${cIdx}`}
                                label={`第 ${rIdx + 1} 行 ${measure.label}`}
                                value={row.values[cIdx]}
                                format={measure.format}
                                onCommit={(next) => updateCellValue(cIdx, rIdx, next)}
                              />
                            </td>
                          ))}
                          <td style={{ textAlign: "center" }}>
                            <button type="button" id={`studio-matrix-remove-row-${rIdx}`} className={`${styles.chipBtn} ${styles.dangerBtn}`} onClick={() => removeRow(rIdx)} aria-label={`删除 ${row.name}`}>
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>}
              </section>
            )}
            {inspectorTab === "columns" && (
              <div className={`${motion.stackedContent} ${motion.panelSwitch}`}>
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
                        <MatrixTextInput
                          id={`studio-matrix-measure-label-${idx}`}
                          label={`第 ${idx + 1} 列基准名`}
                          value={measure.label}
                          onCommit={(label) => updateMeasure(idx, { label })}
                        />
                        <select
                          aria-label={`第 ${idx + 1} 列单位`}
                          id={`studio-matrix-measure-format-${idx}`}
                          value={measure.format}
                          onChange={(e) => updateMeasure(idx, { format: e.target.value as ValueFormat })}
                        >
                          <option value="percent">百分比 (%)</option>
                          <option value="number">纯数字</option>
                          <option value="usd">美元 ($)</option>
                        </select>
                        <select
                          aria-label={`第 ${idx + 1} 列方向`}
                          id={`studio-matrix-measure-direction-${idx}`}
                          value={measure.better}
                          onChange={(e) => updateMeasure(idx, { better: e.target.value as "higher" | "lower" })}
                        >
                          <option value="higher">越高越好</option>
                          <option value="lower">越低越好</option>
                        </select>
                        <button type="button" className={`${styles.chipBtn} ${styles.dangerBtn}`} onClick={() => removeMeasure(idx)} aria-label={`删除列 ${measure.label}`}>
                          <Trash2 size={13} />
                        </button>
                        {(viewMode === "overlay-gain" || viewMode === "raw-stack") && isScoreMeasure(measure) && <label>
                          {viewMode === "overlay-gain" ? "比较指标" : "组成项所属总量"}
                          <input key={`${draftId}-${viewMode}-${idx}-${measure.label}`} id={`studio-matrix-quantity-${idx}`}
                            maxLength={80} defaultValue={viewMode === "overlay-gain" ? measure.comparisonGroup : measure.componentOf}
                            onBlur={event => {
                              const key = viewMode === "overlay-gain" ? "comparisonGroup" : "componentOf";
                              const value = event.currentTarget.value.trim() || undefined;
                              if (measure[key] !== value) updateMeasure(idx, { [key]: value });
                            }} />
                        </label>}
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
                        onChange={(e) => commitDraft({ ...currentDraft(), sortByWeighted: e.target.checked })}
                        style={{ marginRight: 4 }}
                      />
                      按加权分排序
                    </label>
                    <label className={styles.chipBtn}><input type="checkbox" id="studio-matrix-complete-only" checked={completeOnly}
                      onChange={event => commitDraft({ ...currentDraft(), completeOnly: event.target.checked })} /> 仅完整记录参与综合排名</label>
                    <button type="button" id="studio-matrix-reset-weights" className={styles.chipBtn} onClick={resetWeights}>
                      <RotateCcw size={12} /> 等权
                    </button>
                    <label className={styles.chipBtn} style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        id="studio-matrix-show-weighted"
                        checked={displayAverage}
                        disabled={hasMetadata}
                        onChange={(e) => updatePresentation({ showAverage: e.target.checked })}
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
                            disabled={!isScoreMeasure(measure)}
                            value={effectiveWeights[idx]}
                            onChange={(e) => updateWeight(idx, Number(e.target.value))}
                          />
                          <strong>{pct}%</strong>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}
            {inspectorTab === "style" && (
              <section className={`${styles.editorSection} ${motion.panelSwitch}`}>
                <h3>对比表标题与来源（自动保存至本机）</h3>
                <label className={styles.field}>
                  主标题
                  <MatrixTextInput id="studio-matrix-title" label="对比表标题" value={spec.title}
                    onCommit={(title) => commitSpec((c) => ({ ...c, title }))} />
                </label>
                <label className={styles.field}>
                  数据来源说明
                  <MatrixTextInput id="studio-matrix-source" label="数据来源" value={spec.source}
                    onCommit={(source) => commitSpec((c) => ({ ...c, source }))} />
                </label>
                <label className={styles.field}>
                  副标题 / 口径说明
                  <MatrixTextInput id="studio-matrix-description" label="对比表说明" value={spec.description}
                    onCommit={(description) => commitSpec((c) => ({ ...c, description }))} />
                </label>
                <div className={styles.metaGrid}>
                  <select
                    id="studio-matrix-theme"
                    aria-label="对比表主题皮肤"
                    className={styles.boardSelect}
                    value={theme}
                    onChange={(e) => updatePresentation({ theme: e.target.value as MatrixTheme })}
                  >
                    {MATRIX_THEMES.map((item) => (
                      <option key={item.id} value={item.id}>皮肤：{item.label}</option>
                    ))}
                  </select>
                  <select id="studio-matrix-palette" className={styles.boardSelect} aria-label="配色" value={paletteMode}
                    onChange={event => updateAppearance({ paletteMode: event.target.value as ColorPaletteMode })}>
                    <option value="provider">配色：按厂商色</option><option value="distinct">配色：高区分度多彩</option><option value="protagonist">配色：主角撞色</option>
                    <option value="protagonist-brand">配色：主模型与对照用厂商色，其余淡灰</option>
                    <option value="duo">配色：主模型蓝 / 对照版本绿</option>
                  </select>
                  <select id="studio-matrix-protagonist" className={styles.boardSelect} aria-label="主模型" value={protagonistIndex ?? ""}
                    onChange={event => selectHighlight("protagonistIndex", event.target.value)}>
                    <option value="">主模型：无</option>
                    {rowLabels.map((label, index) => <option key={index} value={index} disabled={comparisonIndex === index}>主模型：{label}</option>)}
                  </select>
                  <select id="studio-matrix-comparison" className={styles.boardSelect} aria-label="对照版本" value={comparisonIndex ?? ""}
                    onChange={event => selectHighlight("comparisonIndex", event.target.value)}>
                    <option value="">对照版本：无</option>
                    {rowLabels.map((label, index) => <option key={index} value={index} disabled={protagonistIndex === index}>对照版本：{label}</option>)}
                  </select>
                  <select
                    id="studio-matrix-cell-style"
                    aria-label="单元格呈现样式"
                    className={styles.boardSelect}
                    value={cellStyle}
                    onChange={(e) => updatePresentation({ cellStyle: e.target.value as CellStyleMode })}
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
                    onChange={(e) => updatePresentation({ footerMode: e.target.value as typeof footerMode })}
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
                    onChange={(e) => updatePresentation({ showSubtitle: e.target.value === "show" })}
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
          <MatrixArtworkContext.Provider value={artwork}>
          <section id="studio-matrix-preview" ref={previewRef} tabIndex={-1} className={styles.aaCard} data-theme={theme} aria-label="多基准对比表预览">
            <style>{`#studio-matrix-preview .recharts-tooltip-cursor { display: none; }`}</style>
            <div className={`${styles.aaCardTabs} ${styles.studioPreviewTabs}`} role="tablist" aria-label="矩阵图表类型" onKeyDown={navigateChartTabs} data-export-exclude="true">
              {MATRIX_TABS.map(([id, label]) => (
                <button key={id} type="button" role="tab" id={`studio-matrix-tab-${id === "weighted-bar" ? "weighted" : id}`}
                  className={`${styles.tabBtn} ${motion.interactivePill}`} tabIndex={viewMode === id ? 0 : -1} aria-selected={viewMode === id} onClick={() => updatePresentation({ viewMode: id })}>{label}</button>
              ))}
            </div>

            <div key={presetId} className={`${styles.cardHeader} ${motion.gridSwitch}`}>
              <div className={styles.cardTitleGroup}>
                <h2 className={styles.scoreTitle}><span aria-hidden="true" />{spec.title}</h2>
                {showSubtitle && <p className={styles.scoreCaption}>{spec.description}</p>}
              </div>
            </div>

            {(paletteMode === "duo" || paletteMode === "protagonist-brand") && (viewMode === "table" || viewMode === "weighted-bar") &&
              (visibleProtagonist !== null || visibleComparison !== null) && (
              <ul id="studio-matrix-highlight-legend" aria-label="模型高亮图例" className={styles.legend} style={{ listStyle: "none" }}>
                {([
                  [visibleProtagonist, "主模型"],
                  [visibleComparison, "对照版本"],
                ] as const).map(([index, label]) => index !== null && (
                  <li key={label}>
                    <span aria-hidden="true" style={{ color: previewRowColors[index] }}>●</span> {label} · {previewLabels[index]}
                  </li>
                ))}
              </ul>
            )}
            {visibleIndices.length === 0 ? <div id="studio-matrix-empty" className={styles.chartBody}><p className={styles.empty}>暂无可见模型</p></div> : viewMode === "table" ? (
              <div key={viewMode} className={`${styles.paperTableWrap} ${motion.panelSwitch}`}>
                <table className={styles.paperTable}>
                  <thead>
                    <tr>
                      <th>模型 / 配置</th>
                      {spec.measures.map((m, idx) => (
                        <th key={idx}>
                          <div>{m.label}</div>
                          <small>{isScoreMeasure(m) ? (m.better === "higher" ? "↑ 越高越好" : "↓ 越低越好") : "统计信息 · 不计分"}</small>
                        </th>
                      ))}
                      {displayAverage && (
                        <th>
                          <div>加权综合分</div>
                          <small>{!isNormalizedWeighted ? "↑ 同单位加权" : "↑ 归一化加权(0-100)"}</small>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {weightedRows.map(({ row, originalIndex, weightedScore, measured, possible }) => {
                      const color = previewRowColors[originalIndex];
                      const isBestWeighted = weightedScore !== null && bestWeighted === weightedScore;
                      const isSecondWeighted = !isBestWeighted && weightedScore !== null && secondWeighted === weightedScore;
                      return (
                        <tr key={originalIndex}>
                          <td>
                            <div className={styles.paperModelCell}>
                              <span className={styles.paperAccentBar} style={{ backgroundColor: color }} />
                              <ModelAttributionMark model={row} size={18} />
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
                          {displayAverage && (
                            <td className={isBestWeighted ? styles.paperBestCell : isSecondWeighted ? styles.paperSecondCell : undefined}>
                              {formatCell(weightedScore, weightedFormat)}
                              <small> · 覆盖 {measured}/{possible}</small>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : viewMode === "weighted-bar" ? (
              <div key={viewMode} className={`${styles.chartBody} ${motion.panelSwitch}`}>
                <ScoreChart
                  models={weightedChartModels}
                  metric={(!isNormalizedWeighted ? "加权综合分" : "归一化加权指数 (0–100)") + " · 已测/计分指标"}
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
              <div key={viewMode} id="studio-matrix-model-group" className={`${styles.chartBody} ${motion.panelSwitch}`}>
                <MetricView spec={{ ...previewSpec, kind: "group" }} rowColors={previewRowColors} />
              </div>
            ) : <div key={viewMode} className={`${styles.chartBody} ${motion.panelSwitch}`}>
              {viewMode === "bench-group" && <MatrixBenchmarkGroupedView {...comparisonProps} />}
              {viewMode === "poster" && (
                <MatrixMultiPanelPosterView {...comparisonProps} posterSettings={posterSettings} onPosterSettingsChange={savePosterSettings}
                  participation={visibleParticipation} onMetricParticipationChange={saveMetricParticipation} overlayPair={overlayPair}
                  onAddMetricParticipant={addMetricParticipant} onMetricScoreChange={(metric, row, score) => updateCellValue(metric, visibleIndices[row], score)} />
              )}
              {viewMode === "dumbbell" && <MatrixDumbbellView {...comparisonProps} />}
              {viewMode === "winrate" && <MatrixWinRateMatrixView {...comparisonProps} rowLabels={previewLabels} />}
              {viewMode === "raw-stack" && (chartIssue ? <div id="studio-matrix-raw-stack-incompatible" role="status">
                <p>{chartIssue}</p>
                {spec.measures.some(m => m.role === "uncertainty") && <button type="button" id="studio-matrix-open-interval"
                  className={styles.chipBtn} onClick={() => updatePresentation({ viewMode: "dumbbell" })}>查看区间图</button>}
              </div> : <MatrixAaRawStackView key={presetId} {...comparisonProps} />)}
              {viewMode === "stacked" && <MatrixStackedBreakdownView {...comparisonProps} weights={effectiveWeights} />}
              {viewMode === "radar" && <MatrixRadarView {...comparisonProps} rowLabels={previewLabels} selected={visibleRadarRows}
                hiddenSelectionCount={selectedRadarRows.length - visibleRadarRows.length}
                onToggleRow={index => {
                  const sourceIndex = visibleIndices[index];
                  setRadarSelection(previous => {
                    const current = previous ?? selectedRadarRows;
                    return current.includes(sourceIndex) ? current.filter(row => row !== sourceIndex) : [...current, sourceIndex];
                  });
                }} />}
              {viewMode === "coverage" && <MatrixCoverageView {...comparisonProps} rowLabels={previewLabels} participation={visibleParticipation} />}
              {viewMode === "weight-sensitivity" && <MatrixSensitivityView {...comparisonProps} rowLabels={previewLabels}
                participation={visibleParticipation} settings={presentation.sensitivity}
                onChange={sensitivity => updatePresentation({ sensitivity })} />}
              {viewMode === "rank-distribution" && <MatrixRankDistributionView {...comparisonProps} rowLabels={previewLabels} participation={visibleParticipation} />}
              {viewMode === "slope" && <MatrixSlopeRankView {...comparisonProps} rowLabels={previewLabels} participation={visibleParticipation} />}
              {viewMode === "overlay-gain" && <MatrixOverlayGainView key={presetId} {...comparisonProps}
                pair={gainPair} onPairChange={pair => updateAppearance({ overlayPair: pair })} />}
              {viewMode === "waterfall" && <MatrixWaterfallDeltaView key={presetId} {...comparisonProps} weights={effectiveWeights} />}
              {viewMode === "delta" && <MatrixDeltaBaselineView key={presetId} {...comparisonProps} />}
            </div>}

            {footerMode !== "hidden" && <div className={styles.cardFooter} data-export-exclude={footerMode === "export-hide" ? "true" : undefined}>
              <span>来源：{spec.source}</span>
              <span>
                {viewMode === "weight-sensitivity" ? "共同参评样本 · 模型排榜工作台" : viewMode === "overlay-gain" ? "增益 Δ = 增强分 − 基础分 · 百分比差值以百分点计" : viewMode === "bench-group" ? "按基准并列对比 · 模型排榜工作台" : viewMode === "poster" ? "各分面使用独立原始刻度 · 模型排榜工作台" : viewMode === "dumbbell" ? (spec.measures.some(m => m.role === "uncertainty") ? "测量区间取自原表上下界 · 模型排榜工作台" : "每项基准独立刻度并标注极差 Δ · 模型排榜工作台") : viewMode === "winrate" ? "按非平局共同基准计算两两胜率 · 模型排榜工作台" : viewMode === "stacked" ? "按方向归一化与正权重汇总能力构成 · 模型排榜工作台" : viewMode === "group" ? "按模型分组对比 · 模型排榜工作台" : viewMode === "radar" ? "各指标按优劣方向归一化 · 模型排榜工作台" : viewMode === "slope" ? "各列独立排名 · 模型排榜工作台" : viewMode === "delta" ? "差值按优劣方向计算 · 模型排榜工作台" : viewMode === "weighted-bar"
                  ? "按左侧基准权重实时汇总排名 · 模型排榜工作台"
                  : cellStyle === "heatmap"
                    ? "列内热力色阶（越深代表该项越优） · 模型排榜工作台"
                    : cellStyle === "bars"
                      ? "列内归一化数据条（按模型配色） · 模型排榜工作台"
                      : "粗体高亮为该列最优，下划线为次优 · 模型排榜工作台"}
              </span>
            </div>}
          </section>
          </MatrixArtworkContext.Provider>
        </div>
      </div>
      {modelLibOpen && <ModelLibraryPicker mode="matrix" onAdd={addPresetModel} onClose={() => setModelLibOpen(false)} />}
      {selectedCapsuleRow !== null && spec.rows[selectedCapsuleRow] && (
        <ModelCapsuleEditor idPrefix={matrixCapsulePrefix} title="编辑模型 / Agent"
          models={spec.rows.map((row, index) => ({ key: String(index), name: row.name, provider: row.provider }))}
          selectedKey={String(selectedCapsuleRow)} onSelect={selectCapsuleRow}
          onClose={() => setSelectedCapsuleRow(null)} onBeforeClose={saveCapsuleRow} closeDisabled={capsuleSaving}>
          <MatrixCapsuleFields key={selectedCapsuleRow} row={spec.rows[selectedCapsuleRow]} measures={spec.measures}
            formRef={capsuleFormRef} onSave={saveCapsuleRow} saving={capsuleSaving} status={capsuleStatus} onChange={() => setCapsuleStatus("")} />
        </ModelCapsuleEditor>
      )}
    </>
  );
}
