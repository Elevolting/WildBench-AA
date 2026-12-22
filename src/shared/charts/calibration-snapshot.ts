import { calibrationPoints } from "./aggregate-series";
import { calibrationCohortKey, calibrationRecord, calibrationRoster, calibrationSeriesKey, calibrationSourceLimit,
  exactCalibrationValue, readCalibrationChoice, readCalibrationJson, readNativeCalibrationSource,
  type CalibrationChartInfo, type CalibrationChoice } from "./calibration-snapshot-source";
import type { CalibrationObservation, XYChartSpec } from "./chart-spec";
import { validId } from "../work-library";

export const calibrationSnapshotType = "wildbench-calibration-snapshot";
export const calibrationSnapshotLimit = 5000;
export const calibrationSnapshotBytes = 2 * 1024 * 1024;

export interface CalibrationCopySource { library: string; id: string; version: number; rawSha256?: string }
type Answer = Pick<CalibrationObservation, "confidence" | "correct">;
type CohortProof = { firstObservation: number; seriesFirstObservation: number; count: number };
type CalibrationSnapshotRow = Omit<CalibrationObservation, keyof Answer> & {
  rowId: string; sourceOrdinal: number; captured: Answer; current: Answer;
};

export interface CalibrationSnapshot {
  type: typeof calibrationSnapshotType;
  version: 1;
  chart: CalibrationChartInfo;
  origin: { source: CalibrationCopySource; sourceCount: number; choice: CalibrationChoice; cohorts: CohortProof[] };
  observations: CalibrationSnapshotRow[];
}

export function isCalibrationSnapshotEnvelope(value: unknown): boolean {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.hasOwn(value, "type") &&
    (value as { type: unknown }).type === calibrationSnapshotType;
}

function encode(value: unknown, spacing?: number): string {
  return JSON.stringify(value, (_, item: unknown) => {
    if (typeof item === "number" && (!Number.isFinite(item) || Object.is(item, -0))) {
      throw new TypeError("校准数据不能把非有限数或负零改写为 0 或缺测。");
    }
    return item;
  }, spacing);
}

function readSource(value: unknown): CalibrationCopySource {
  const { library, id, version, rawSha256 } = calibrationRecord(value, ["library", "id", "version"], "校准来源版本", ["rawSha256"]);
  if (!validId(library) || !validId(id) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    throw new TypeError("请先核对原校准图的工作库、作品和版本。");
  }
  if (typeof rawSha256 !== "string" || !/^[a-f0-9]{64}$/.test(rawSha256)) {
    if (rawSha256 !== undefined) throw new TypeError("校准原始 UTF-8 摘要无效。");
    return { library, id, version };
  }
  return { library, id, version, rawSha256 };
}

function ordinal(value: unknown, count: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= count;
}

function rowIdentity(sourceOrdinal: number) { return "calibration-observation-" + sourceOrdinal; }

function readAnswer(value: unknown): Answer {
  const { confidence, correct } = calibrationRecord(value, ["confidence", "correct"], "校准原始回答");
  if (typeof confidence !== "number" || !Number.isFinite(confidence) || Object.is(confidence, -0) || confidence < 0 || confidence > 1) {
    throw new TypeError("校准置信度须是 0 到 1 的有限数，不能用负零。");
  }
  if (correct !== null && typeof correct !== "boolean") throw new TypeError("校准结果须为正确、错误或明确的 null（拒答）。");
  return { confidence, correct };
}

function rawObservation(row: CalibrationSnapshotRow, which: "captured" | "current"): CalibrationObservation {
  const { name, provider, series, benchmark } = row;
  return { name, provider, series, benchmark, ...row[which] };
}

function readRows(value: unknown, sourceCount: number): CalibrationSnapshotRow[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > calibrationSnapshotLimit) {
    throw new RangeError("校准副本须完整保留 1 至 " + calibrationSnapshotLimit + " 条原观测，不会截取队列。");
  }
  let previous = 0;
  return value.map(item => {
    const { rowId, sourceOrdinal, name, provider, series, benchmark, captured, current } = calibrationRecord(item,
      ["rowId", "sourceOrdinal", "name", "provider", "series", "benchmark", "captured", "current"], "校准观测");
    if (!ordinal(sourceOrdinal, sourceCount) || sourceOrdinal <= previous || rowId !== rowIdentity(sourceOrdinal) ||
        typeof name !== "string" || typeof provider !== "string" || typeof series !== "string" || typeof benchmark !== "string") {
      throw new TypeError("校准原序、稳定标识或系列/基准身份无效，不能按名称重新绑定。");
    }
    previous = sourceOrdinal;
    return { rowId, sourceOrdinal, name, provider, series, benchmark, captured: readAnswer(captured), current: readAnswer(current) };
  });
}

function readCohortProof(input: unknown, choice: CalibrationChoice, rows: CalibrationSnapshotRow[]): CohortProof[] {
  const roster = calibrationRoster(rows.map(row => ({ sourceOrdinal: row.sourceOrdinal, observation: rawObservation(row, "captured") })));
  if (!Array.isArray(input) || input.length !== roster.cohorts.length) throw new TypeError("校准基准队列与原观测数量不一致。");
  const derived = (choice.mode === "series" ? roster.series : roster.cohorts).map(row => row.firstObservation);
  if (!exactCalibrationValue(derived, choice.firstObservations)) throw new TypeError("框选与完整原系列或基准队列不一致。");
  const byOrdinal = new Map(rows.map(row => [row.sourceOrdinal, row]));
  const seriesOrdinals = new Map<string, number>(), ordinalSeries = new Map<number, string>();
  return input.map((item, i) => {
    const { firstObservation, seriesFirstObservation, count } = calibrationRecord(item,
      ["firstObservation", "seriesFirstObservation", "count"], "校准队列记录");
    const expected = roster.cohorts[i], key = calibrationSeriesKey(expected);
    if (firstObservation !== expected.firstObservation || count !== expected.total ||
        !ordinal(seriesFirstObservation, expected.seriesFirstObservation) ||
        (choice.mode === "series" && seriesFirstObservation !== expected.seriesFirstObservation)) {
      throw new TypeError("所选队列的原系列首条或完整观测数不一致。");
    }
    const witness = byOrdinal.get(seriesFirstObservation);
    if ((witness && calibrationSeriesKey(witness) !== key) ||
        (seriesOrdinals.has(key) && seriesOrdinals.get(key) !== seriesFirstObservation) ||
        (ordinalSeries.has(seriesFirstObservation) && ordinalSeries.get(seriesFirstObservation) !== key)) {
      throw new TypeError("不同校准系列不能借用或更换同一个原首序。");
    }
    seriesOrdinals.set(key, seriesFirstObservation);
    ordinalSeries.set(seriesFirstObservation, key);
    return { firstObservation, seriesFirstObservation, count };
  });
}

function normalize(value: unknown): CalibrationSnapshot {
  const { type, version, chart, origin, observations } = calibrationRecord(value,
    ["type", "version", "chart", "origin", "observations"], "校准快照");
  if (type !== calibrationSnapshotType || version !== 1) throw new TypeError("需要完整的私有校准快照 v1。");
  const { source, sourceCount, choice, cohorts } = calibrationRecord(origin,
    ["source", "sourceCount", "choice", "cohorts"], "校准来源");
  if (!ordinal(sourceCount, calibrationSourceLimit)) throw new TypeError("原校准观测总量无效。");
  const scope = readSource(source);
  const selected = readCalibrationChoice(choice);
  const rows = readRows(observations, sourceCount);
  const proof = readCohortProof(cohorts, selected, rows);
  const info = calibrationRecord(chart, ["title", "description", "source", "referenceUrl", "x", "y"], "原校准坐标和说明", ["seriesRole"]);
  const checked = readNativeCalibrationSource(encode({
    kind: "calibration", ...info, calibrationObservations: rows.map(row => rawObservation(row, "current")),
  }));
  return { type, version, chart: checked.chart, origin: { source: scope, sourceCount, choice: selected, cohorts: proof }, observations: rows };
}

export function readCalibrationSnapshot(text: string): CalibrationSnapshot {
  return normalize(readCalibrationJson(text, calibrationSnapshotBytes, "校准快照"));
}

export function serializeCalibrationSnapshot(value: CalibrationSnapshot): string {
  const wire = encode(normalize(value), 2);
  if (new TextEncoder().encode(wire).length > calibrationSnapshotBytes) {
    throw new RangeError("所选完整校准队列超过私有快照大小上限，未截取原始观测。");
  }
  return wire;
}

/** Select whole series, or whole benchmark cohorts keyed by their global first observation. */
export function createCalibrationSnapshot(raw: string, from: CalibrationCopySource, choice: CalibrationChoice): CalibrationSnapshot {
  const source = readSource(from), selection = readCalibrationChoice(choice);
  const { chart, observations, roster } = readNativeCalibrationSource(raw);
  const candidates = selection.mode === "series" ? roster.series : roster.cohorts;
  const available = new Set(candidates.map(row => row.firstObservation));
  if (selection.firstObservations.some(ordinal => !available.has(ordinal))) {
    throw new TypeError("所选原系列或完整基准队列已变化，不能以同名或显示位置替换。");
  }
  const first = new Set(selection.firstObservations);
  const selected = roster.cohorts.filter(row => first.has(selection.mode === "series" ? row.seriesFirstObservation : row.firstObservation));
  if (selected.reduce((n, cohort) => n + cohort.total, 0) > calibrationSnapshotLimit) {
    throw new RangeError("完整校准队列超过 " + calibrationSnapshotLimit + " 条；请缩小完整队列范围，不会抽样。");
  }
  const keys = new Set(selected.map(calibrationCohortKey));
  const rows = observations.flatMap(({ confidence, correct, ...identity }, index) => keys.has(calibrationCohortKey(identity)) ? [{
    ...identity, rowId: rowIdentity(index + 1), sourceOrdinal: index + 1,
    captured: { confidence, correct }, current: { confidence, correct },
  }] : []);
  const result: CalibrationSnapshot = {
    type: calibrationSnapshotType, version: 1, chart,
    origin: { source, sourceCount: observations.length, choice: selection, cohorts: selected.map(cohort => ({
      firstObservation: cohort.firstObservation, seriesFirstObservation: cohort.seriesFirstObservation, count: cohort.total,
    })) },
    observations: rows,
  };
  return readCalibrationSnapshot(serializeCalibrationSnapshot(result));
}

/** Ordinary display projection only. Never sends source IDs, benchmarks or answer rows. */
export function projectCalibrationSnapshot(value: CalibrationSnapshot): {
  spec: XYChartSpec & { kind: "calibration" }; answered: number; refused: number; hasDisplayBins: boolean;
} {
  const { chart, observations } = normalize(value);
  const current = observations.map(row => rawObservation(row, "current"));
  const refused = current.filter(row => row.correct === null).length;
  const points = calibrationPoints(current);
  return { spec: { kind: "calibration", ...chart, points }, answered: current.length - refused, refused, hasDisplayBins: points.length > 0 };
}

export class CalibrationSourceConflict extends Error {}

export function assertCalibrationSnapshotUpdate(before: CalibrationSnapshot, after: CalibrationSnapshot): void {
  const original = normalize(before), next = normalize(after);
  const immutable = (snapshot: CalibrationSnapshot) => ({
    chart: snapshot.chart, origin: snapshot.origin,
    rows: snapshot.observations.map(({ current: _current, ...value }) => { void _current; return value; }),
  });
  if (!exactCalibrationValue(immutable(original), immutable(next))) {
    throw new CalibrationSourceConflict("原校准口径、原值、行顺序或来源绑定不能更改；只允许修改当前回答。");
  }
}

type CalibrationActiveHead = { id: string; version: number; body: Record<string, unknown>; trashed: boolean };

/** The caller must supply the live selected head from the same write transaction.
 * A standalone conforming file does not authenticate its historical source. */
export function assertCalibrationSnapshotSource(target: CalibrationSnapshot, joinedLibrary: unknown,
  activeHead: CalibrationActiveHead | null): void {
  const checked = normalize(target);
  const { source, choice } = checked.origin;
  if (!validId(joinedLibrary) || joinedLibrary !== source.library || !activeHead || activeHead.trashed !== false ||
      activeHead.id !== source.id || activeHead.version !== source.version || activeHead.body.id !== source.id ||
      activeHead.body.kind !== "chart" || typeof activeHead.body.document !== "string") {
    throw new CalibrationSourceConflict("原工作库、校准图或活动版本已变化，不核准副本。");
  }
  let rebuilt: CalibrationSnapshot;
  try { rebuilt = createCalibrationSnapshot(activeHead.body.document, source, choice); }
  catch { throw new CalibrationSourceConflict("无法从原校准图核对完整原始队列，不核准副本。"); }
  if (!exactCalibrationValue(rebuilt, checked)) {
    throw new CalibrationSourceConflict("副本与原校准队列不一致；原置信度、回答、完整数量和顺序必须与来源一致。");
  }
}
