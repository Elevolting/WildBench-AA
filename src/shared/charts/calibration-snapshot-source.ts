import { readDocumentJson } from "../document-json";
import { readChartDocument } from "./chart-document";
import type { CalibrationObservation, ChartInfo, XYChartSpec } from "./chart-spec";

export const calibrationSourceLimit = 20_000;
export const calibrationSourceBytes = 8 * 1024 * 1024;

export type CalibrationChartInfo = ChartInfo & Pick<XYChartSpec, "x" | "y" | "seriesRole">;
export type CalibrationChoice = { mode: "series" | "benchmarks"; firstObservations: readonly number[] };

type SeriesKey = Pick<CalibrationObservation, "name" | "provider" | "series">;
type CohortKey = SeriesKey & Pick<CalibrationObservation, "benchmark">;
type Counts = { total: number; answered: number; refused: number };
export type CalibrationSeriesSummary = SeriesKey & Counts & { firstObservation: number };
export type CalibrationCohortSummary = CohortKey & Counts & { firstObservation: number; seriesFirstObservation: number };

export function calibrationSeriesKey(row: SeriesKey) { return JSON.stringify([row.name, row.provider, row.series]); }
export function calibrationCohortKey(row: CohortKey) { return JSON.stringify([row.name, row.provider, row.series, row.benchmark]); }

export function exactCalibrationValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return false;
  const entries = Object.entries(a).filter(([, value]) => value !== undefined);
  const right = b as Record<string, unknown>;
  return entries.length === Object.values(right).filter(value => value !== undefined).length &&
    entries.every(([key, value]) => Object.hasOwn(right, key) && exactCalibrationValue(value, right[key]));
}

export function readCalibrationJson(text: string, limit: number, label: string) {
  if (new TextEncoder().encode(text).length > limit) throw new RangeError(label + "超过可完整保存的大小，不会截取原观测。");
  const value = readDocumentJson(text);
  const objects: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") objects.push(new Set());
    else if (match[0] === "}") objects.pop();
    else if (match[1]) {
      const field: string = JSON.parse(match[0].slice(0, -match[1].length));
      const found = objects.at(-1);
      if (found?.has(field)) throw new TypeError(label + "包含重复字段。");
      found?.add(field);
    }
  }
  return value;
}

export function calibrationRecord(raw: unknown, required: readonly string[], label: string,
  optional: readonly string[] = []): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !required.every(k => Object.hasOwn(raw, k)) ||
      Object.keys(raw).some(key => !required.includes(key) && !optional.includes(key))) {
    throw new TypeError(label + "缺少字段或含有未知字段。");
  }
  return raw as Record<string, unknown>;
}

export function readCalibrationChoice(value: unknown): CalibrationChoice {
  const { mode, firstObservations } = calibrationRecord(value, ["mode", "firstObservations"], "校准框选");
  if ((mode !== "series" && mode !== "benchmarks") || !Array.isArray(firstObservations) ||
      firstObservations.length < 1 || firstObservations.length > calibrationSourceLimit) {
    throw new TypeError("请明确选择完整系列或完整基准队列。");
  }
  const ordinals = Array.from(firstObservations);
  if (ordinals.some((n, i) => !Number.isSafeInteger(n) || n < 1 || n > calibrationSourceLimit || (i > 0 && n <= ordinals[i - 1]))) {
    throw new TypeError("原来源首条序号须按原序排列且不重复。");
  }
  return { mode, firstObservations: ordinals };
}

function addCount(tally: Counts, row: CalibrationObservation) {
  tally.total++;
  if (row.correct === null) tally.refused++;
  else tally.answered++;
}

export function calibrationRoster(rows: readonly { sourceOrdinal: number; observation: CalibrationObservation }[]) {
  const series = new Map<string, CalibrationSeriesSummary>();
  const cohorts = new Map<string, CalibrationCohortSummary>();
  for (const { sourceOrdinal, observation } of rows) {
    const { name, provider, series: label, benchmark } = observation;
    const seriesKey = calibrationSeriesKey(observation), cohortKey = calibrationCohortKey(observation);
    const group = series.get(seriesKey) ?? { name, provider, series: label, firstObservation: sourceOrdinal, total: 0, answered: 0, refused: 0 };
    series.set(seriesKey, group);
    const cohort = cohorts.get(cohortKey) ?? { name, provider, series: label, benchmark, firstObservation: sourceOrdinal,
      seriesFirstObservation: group.firstObservation, total: 0, answered: 0, refused: 0 };
    cohorts.set(cohortKey, cohort);
    addCount(group, observation);
    addCount(cohort, observation);
  }
  return { series: [...series.values()], cohorts: [...cohorts.values()] };
}

/** Authenticate the data scope, not Gallery display styling. Never infer answer rows from points. */
export function readNativeCalibrationSource(
  text: string,
): { chart: CalibrationChartInfo; observations: CalibrationObservation[]; roster: ReturnType<typeof calibrationRoster> } {
  const raw = readCalibrationJson(text, calibrationSourceBytes, "原校准图");
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || raw.kind !== "calibration" ||
      !Object.hasOwn(raw, "calibrationObservations")) {
    throw new TypeError("只能从真实校准原始观测建立副本。已汇总的分箱不能反推出答题或拒答记录。");
  }
  const { spec } = readChartDocument(text);
  if (spec.kind !== "calibration" || !spec.calibrationObservations) throw new TypeError("原校准观测无效。");
  const { points, calibrationObservations, kind: _kind, ...chart } = spec;
  const { libraryAppearance: _style, points: cached, ...saved } = raw;
  void _kind; void _style;
  if (!exactCalibrationValue(saved, { kind: "calibration", ...chart, calibrationObservations })) {
    throw new TypeError("原校准图包含无法完整辨认的原始字段或文本，未创建副本。");
  }
  if (cached !== undefined && !exactCalibrationValue(cached, points)) {
    throw new TypeError("已保存的派生分箱和原始观察计算不一致，未创建副本。");
  }
  if (calibrationObservations.some(row => Object.is(row.confidence, -0))) {
    throw new TypeError("原始置信度含负零，不能无损改成 0。");
  }
  const roster = calibrationRoster(calibrationObservations.map((observation, index) => ({ sourceOrdinal: index + 1, observation })));
  return { chart, observations: calibrationObservations, roster };
}
