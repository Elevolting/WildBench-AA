import type { ChartMeasure } from "../../../../shared/charts/chart-spec";
import { isMatrixEvaluationMeasure, reconcileSensitivity } from "../../../../shared/matrix-chart-selections";
import { validateMatrixColumnNames } from "../../../../shared/matrix-import";
import { withoutMeasure } from "./matrix-edits";
import { defaultMeasureWeights } from "../../weighted-ranking";
import type { MatrixSession } from "./studio-matrix-session";

export function matrixColumnActions(session: MatrixSession) {
  const { currentDraft, commitDraft, setError, presentationRef, replaceMatrix } = session;
  const { spec } = session.saved.draft;

  async function updateMeasure(index: number, patch: Partial<ChartMeasure>) {
    const current = currentDraft();
    if (current.spec.measures.length !== spec.measures.length || !current.spec.measures[index]) {
      setError("指标列正在更新，请确认后再编辑。");
      return;
    }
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
    await replaceMatrix({
      ...current,
      spec: { ...current.spec, measures },
      appearance: { ...current.appearance, posterSettings: nextPoster },
      presentation: reconcileSensitivity(nextPresentation, measures),
    });
  }

  function editMeasureLabel(index: number, label: string): string | null {
    const measures = currentDraft().spec.measures;
    if (measures.length !== spec.measures.length || !measures[index]) return "指标列正在更新，请确认后再编辑。";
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
      ...(current.columnIds && { columnIds: [...current.columnIds, crypto.randomUUID()] }),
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
    const next = withoutMeasure(current, index);
    void replaceMatrix({ ...next, presentation: reconcileSensitivity(presentationRef.current, next.spec.measures) });
  }

  function updateWeight(index: number, value: number) {
    const current = currentDraft();
    if (current.spec.measures.length !== spec.measures.length) {
      setError("指标列正在更新，请确认后再调整权重。");
      return;
    }
    commitDraft({ ...current, weights: current.weights.map((weight, idx) => idx === index ? value : weight) });
  }

  function resetWeights() {
    const current = currentDraft();
    commitDraft({ ...current, weights: defaultMeasureWeights(current.spec.measures) });
  }

  return { updateMeasure, editMeasureLabel, addMeasure, removeMeasure, updateWeight, resetWeights };
}
