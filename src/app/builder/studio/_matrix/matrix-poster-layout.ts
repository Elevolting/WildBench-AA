import type { ChartMeasure } from "../../../../shared/charts/chart-spec";
import { modelOrder, numericUnit, type ComparisonProps } from "./matrix-comparison";
import { isMatrixEvaluationMeasure, type MatrixOverlayPair, type MatrixParticipation, type MatrixPosterSettings } from "../../matrix-store";
import { normalizeColumn } from "../../weighted-ranking";

function posterBandSize(columns: 2 | 3 | 4): number {
  return { 2: 12, 3: 10, 4: 8 }[columns];
}

export const toolsSuffix = /\s+(?:[（(]\s*)?(?:w\s*\/\s*tools?|with\s+tools?|工具增强|工具版)[)）]?$/i;
const enhancedSuffix = /\s+(?:[（(]\s*)?(?:enhanced|增强版|增强)[)）]?$/i;
const baseSuffix = /\s+(?:[（(]\s*)?(?:no\s+tools?|without\s+tools?|w\s*\/\s*o\s+tools?|基础版)[)）]?$/i;

function posterOverlayPairs(measures: readonly ChartMeasure[], configured: MatrixOverlayPair | undefined): MatrixOverlayPair[] {
  const pairs: MatrixOverlayPair[] = [];
  const paired = new Set<number>();

  function addPair(base: number, enhanced: number) {
    const lower = measures[base];
    const upper = measures[enhanced];
    if (!lower || !upper || base === enhanced || paired.has(base) || paired.has(enhanced) ||
      ![lower, upper].every(measure => isMatrixEvaluationMeasure(measure) && measure.better === "higher" && measure.scale === "linear") ||
      lower.format !== upper.format || numericUnit(lower) !== numericUnit(upper)) return;
    pairs.push({ base, enhanced });
    paired.add(base);
    paired.add(enhanced);
  }

  if (configured) addPair(configured.base, configured.enhanced);
  measures.forEach(({ label }, enhanced) => {
    const stem = label.replace(toolsSuffix, "").replace(enhancedSuffix, "");
    if (stem === label) return;
    const base = measures.findIndex(measure => measure.label.replace(baseSuffix, "").trim().toLowerCase() === stem.trim().toLowerCase());
    addPair(base, enhanced);
  });
  return pairs;
}

export interface PosterBarScores {
  base: number | null;
  enhanced: number | null;
}

interface PosterLayoutInput extends Pick<ComparisonProps, "spec" | "protagonistIndex"> {
  posterSettings: MatrixPosterSettings;
  overlayPair: MatrixOverlayPair | undefined;
  participation: MatrixParticipation;
}

export function matrixPosterLayout({ spec, protagonistIndex, posterSettings, overlayPair, participation }: PosterLayoutInput) {
  const order = modelOrder(spec, protagonistIndex);
  const { facetBy, columns, orientation, overviewMetricIndex, stackOverlays } = posterSettings;
  const vertical = orientation === "vertical";
  const measures = spec.measures.map((measure, col) => ({ measure, col }));
  const availablePairs = posterOverlayPairs(spec.measures, overlayPair);
  const pairs = facetBy === "benchmark" && stackOverlays !== false ? availablePairs : [];
  const pairedOverview = pairs.find(pair => pair.enhanced === overviewMetricIndex)?.base ?? overviewMetricIndex;
  const overviewOptions = measures.filter(({ measure, col }) => isMatrixEvaluationMeasure(measure) && !pairs.some(pair => pair.enhanced === col));
  const selectedOverview = overviewOptions.find(({ col }) => col === pairedOverview);
  const overview = facetBy === "benchmark" ? selectedOverview?.col ?? null : null;
  const suggestedOverview = overviewOptions.find(({ measure }) => /^(overall|总览|总分|综合评分|综合得分)$/i.test(measure.label.trim())) ?? overviewOptions[0];
  const participatingRows = spec.measures.map((_, col) => new Set(participation[col] ?? order));
  const benchmarkPanels = measures.filter(({ col }) => !pairs.some(pair => pair.enhanced === col)).map(panel => {
    const enhancedCol = pairs.find(pair => pair.base === panel.col)?.enhanced;
    const lower = participatingRows[panel.col];
    const upper = enhancedCol === undefined ? undefined : participatingRows[enhancedCol];
    const members = order.filter(index => lower.has(index) || upper?.has(index));
    const scores = new Map(members.map(index => [index, {
      base: lower.has(index) ? spec.rows[index].values[panel.col] ?? null : null,
      enhanced: enhancedCol !== undefined && upper?.has(index) ? spec.rows[index].values[enhancedCol] ?? null : null,
    }]));
    const values = [...scores.values()].flatMap(({ base, enhanced }) => [base, enhanced].filter(value => value !== null));
    const { min, max } = values.reduce((range, value) => ({ min: Math.min(range.min, value), max: Math.max(range.max, value) }), { min: 0, max: 0 });
    const span = max - min || 1;
    const zero = -min / span * 100;
    return { ...panel, members, enhancedCol, scores, min, max, span, zero };
  });
  const detailPanels = benchmarkPanels.filter(({ col }) => col !== overview);
  const overviewPanel = benchmarkPanels.find(({ col }) => col === overview);
  const panels = overviewPanel ? [overviewPanel, ...detailPanels] : detailPanels;
  const visibleParticipants = new Set<number>();
  for (const { members } of panels) {
    for (const index of members) visibleParticipants.add(index);
  }
  const visibleOrder = order.filter(index => visibleParticipants.has(index));
  const gridCount = Math.max(1, Math.min(columns, facetBy === "model" ? order.length : detailPanels.length));
  const bandSize = posterBandSize(gridCount === 4 ? 4 : gridCount === 3 ? 3 : 2);
  const hasVerticalPanels = vertical || pairs.length > 0;
  const numbered = facetBy === "benchmark" && hasVerticalPanels && !posterSettings.showModelNames
    && (panels.some(({ col, enhancedCol }) => participation[col] !== undefined || enhancedCol !== undefined) || visibleOrder.length > bandSize);
  const widestPanel = Math.max(0, ...detailPanels.map(({ members }) => members.length));
  const panelWidth = facetBy === "model"
    ? (vertical ? Math.max(240, spec.measures.length * 76 + 24) : 290)
    : (hasVerticalPanels ? Math.max(214, Math.min(widestPanel, bandSize) * (gridCount === 4 ? 43 : 52) + 24) : 290);
  const normalizedCols = facetBy === "model" ? spec.measures.map((measure, col) => normalizeColumn(
    spec.rows.map((row, index) => participatingRows[col].has(index) ? row : { ...row, values: [] }), col, measure.better)) : [];
  const ranksByCol = spec.measures.map((measure, col) => {
    const valid = spec.rows.flatMap((row, index) => !participatingRows[col].has(index) || row.values[col] == null ? [] : [row.values[col]]);
    if (facetBy === "model") valid.sort((a, b) => (measure.better === "higher" ? b - a : a - b));
    return valid;
  });
  return {
    order, vertical, availablePairs, overviewOptions, selectedOverview, overview, suggestedOverview, panels,
    visibleOrder, gridCount, bandSize, hasVerticalPanels, numbered, panelWidth, participatingRows, normalizedCols, ranksByCol,
  };
}
