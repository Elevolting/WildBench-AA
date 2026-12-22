import { calibrationRoster } from "../../../../shared/charts/calibration-snapshot-source";
import { defaultChartAppearance, serializeChartDocument } from "../../../../shared/charts/chart-document";
import { projectCalibrationSnapshot, type CalibrationSnapshot } from "../../../../shared/charts/calibration-snapshot";
import { numericText, parseDecimalNumber } from "../../../../shared/ranking-number";

export const calibrationPageSize = 20;
export type CalibrationResult = "correct" | "incorrect" | "refused";
export type CalibrationPanelEdit = { confidence?: string; result?: CalibrationResult };
export type CalibrationPanelEdits = ReadonlyMap<string, CalibrationPanelEdit>;

export const calibrationResultLabels = {
  correct: "正确", incorrect: "错误", refused: "拒答",
} as const satisfies Record<CalibrationResult, string>;

export function calibrationResult(value: boolean | null): CalibrationResult {
  return value === true ? "correct" : value === false ? "incorrect" : "refused";
}

export function calibrationPanelPage(snapshot: CalibrationSnapshot, requested: number) {
  const total = snapshot.observations.length;
  const pages = Math.max(1, Math.ceil(total / calibrationPageSize));
  const page = Math.max(0, Math.min(pages - 1, Number.isSafeInteger(requested) ? requested : 0));
  const start = page * calibrationPageSize, end = Math.min(total, start + calibrationPageSize);
  return { rows: snapshot.observations.slice(start, end), total, pages, page, start, end };
}

export class CalibrationPanelInputError extends TypeError {
  constructor(readonly rowId: string, readonly sourceOrdinal: number | null, readonly field: "confidence" | "result", message: string) {
    super(message);
  }
}

/** Apply only staged current values to stable IDs, independently of the page currently displayed. */
export function applyCalibrationPanelEdits(snapshot: CalibrationSnapshot, edits: CalibrationPanelEdits): CalibrationSnapshot {
  const known = new Set(snapshot.observations.map(row => row.rowId));
  for (const id of edits.keys()) if (!known.has(id)) {
    throw new CalibrationPanelInputError(id, null, "confidence", "待保存的原观测已变化，请重新核对原记录。");
  }
  const next = snapshot.observations.map(row => {
    const edit = edits.get(row.rowId);
    if (!edit) return row;
    const label = "原观测第 " + row.sourceOrdinal + " 条：";
    let confidence = row.current.confidence, correct = row.current.correct;
    if (edit.confidence !== undefined) {
      const literal = numericText(edit.confidence), value = parseDecimalNumber(literal);
      if (value === null || value < 0 || value > 1 || (value === 0 && literal.startsWith("-"))) {
        throw new CalibrationPanelInputError(row.rowId, row.sourceOrdinal, "confidence",
          label + "置信度必须填写 0 到 1 的有效数值，不能留空、填百分号或负零。");
      }
      confidence = value;
    }
    if (edit.result !== undefined) {
      if (!Object.hasOwn(calibrationResultLabels, edit.result)) {
        throw new CalibrationPanelInputError(row.rowId, row.sourceOrdinal, "result", label + "请选择正确、错误或拒答。");
      }
      correct = edit.result === "correct" ? true : edit.result === "incorrect" ? false : null;
    }
    return confidence === row.current.confidence && correct === row.current.correct ? row :
      { ...row, current: { confidence, correct } };
  });
  return { ...snapshot, observations: next };
}

/** Ordinary chart output is only the already-derived visual; no raw answers or scope. */
export function exportCalibrationDerivedJson(derived: ReturnType<typeof projectCalibrationSnapshot>): string {
  if (!derived.hasDisplayBins) throw new TypeError("没有达到条件的分箱，不能生成普通派生图文件。");
  const { title, description, source, referenceUrl, x, y, seriesRole, points } = derived.spec;
  return serializeChartDocument({ spec: { kind: "calibration", title, description, source, referenceUrl, x, y, seriesRole,
    points: points.map(({ name, provider, series, x, y, samples }) => ({ name, provider, series, x, y, samples })),
  }, appearance: defaultChartAppearance });
}

/** Private editor summary of the complete cohorts, independent of the current page. */
export function calibrationPanelCohorts(snapshot: CalibrationSnapshot) {
  const initial = calibrationRoster(snapshot.observations.map(({ sourceOrdinal, captured, name, provider, series, benchmark }) => ({
    sourceOrdinal, observation: { name, provider, series, benchmark, ...captured },
  })));
  const current = calibrationRoster(snapshot.observations.map(({ sourceOrdinal, current, name, provider, series, benchmark }) => ({
    sourceOrdinal, observation: { name, provider, series, benchmark, ...current },
  })));
  const answers = new Map(current.cohorts.map(group => [group.firstObservation, group.answered]));
  return initial.cohorts.map(group => {
    const currentAnswered = answers.get(group.firstObservation);
    if (currentAnswered === undefined) throw new TypeError("当前队列与原始基准绑定不一致。");
    return { ...group, currentAnswered };
  });
}
