import { isScoreMeasure, type ChartMeasure } from "../../chart-library/chart-spec";
import type { MatrixPresentation, MatrixSensitivitySettings } from "../../matrix-presentation";

export type MatrixRowPair = readonly [number | null, number | null];

export function selectWaterfallRow([a, b]: MatrixRowPair, role: 0 | 1, index: number): MatrixRowPair {
  return role === 0 ? [index, index === b ? a : b] : [index === a ? b : a, index];
}

export function isMatrixEvaluationMeasure(measure: ChartMeasure): boolean {
  return isScoreMeasure(measure) && measure.format !== "date";
}

export function sensitivityMeasures(measures: readonly ChartMeasure[], settings: MatrixSensitivitySettings | undefined) {
  const choices = measures.flatMap((measure, column) => isMatrixEvaluationMeasure(measure) ? [{ measure, column }] : []);
  if (choices.length < 2) return null;
  const knownB = choices.find(({ measure }) => measure.label === settings?.metricB);
  const a = choices.find(({ measure }) => measure.label === settings?.metricA) ??
    choices.find(item => item !== knownB) ?? choices[0];
  const b = knownB && knownB !== a ? knownB : choices.find(item => item !== a) ?? choices[1];
  return { choices, a, b };
}

export function reconcileSensitivity(presentation: MatrixPresentation, measures: readonly ChartMeasure[]): MatrixPresentation {
  const { sensitivity } = presentation;
  if (!sensitivity) return presentation;
  const selection = sensitivityMeasures(measures, sensitivity);
  if (!selection) {
    const next = { ...presentation };
    delete next.sensitivity;
    return next;
  }
  const metricA = selection.a.measure.label;
  const metricB = selection.b.measure.label;
  if (metricA === sensitivity.metricA && metricB === sensitivity.metricB) return presentation;
  return { ...presentation, sensitivity: { metricA, metricB, weightA: sensitivity.weightA } };
}
