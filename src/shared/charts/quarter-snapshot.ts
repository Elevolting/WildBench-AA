import { sameDocumentValue } from "../document-json";
import { validId } from "../work-library";
import type { PlotPoint } from "./chart-spec";
import { aggregateQuarterObservations, quarterStartUtc, type QuarterAggregatedRow } from "./quarter-aggregation";
import { quarterGroupKey, quarterJson, quarterRecord, quarterScopeRoster, quarterSourcePointLimit, quarterSourceUtf8,
  readNativeQuarterSource, readQuarterChoice, type QuarterChartInfo, type QuarterChoice } from "./quarter-snapshot-source";

export const quarterSnapshotType = "wildbench-quarter-snapshot";
export const quarterProjectionType = "wildbench-quarter-aggregates";
export const quarterSnapshotPointLimit = quarterSourcePointLimit;
export const quarterSnapshotBytes = 1024 * 1024;

export interface QuarterCopySource { library: string; id: string; version: number; rawSha256?: string }
type Measures = { value: number; samples: number | null; order: number | null };
type QuarterScope = ReturnType<typeof quarterScopeRoster>[QuarterChoice["mode"]][number];
export type QuarterSnapshotRow = {
  rowId: string; sourceOrdinal: number; name: string; provider: string; series: string; utcEpochMs: number;
  captured: Measures; current: Measures;
};

export interface QuarterSnapshot {
  type: typeof quarterSnapshotType;
  version: 1;
  chart: QuarterChartInfo;
  origin: { source: QuarterCopySource; sourceCount: number; choice: QuarterChoice; groups: QuarterScope[] };
  observations: QuarterSnapshotRow[];
}

export interface PublicQuarterProjection {
  type: typeof quarterProjectionType;
  version: 1;
  timeZone: "UTC";
  chart: QuarterChartInfo;
  series: string[];
  quarters: QuarterAggregatedRow[];
}

function json(value: unknown, spaces?: number): string {
  return JSON.stringify(value, (_, item: unknown) => {
    if (typeof item === "number" && (!Number.isFinite(item) || Object.is(item, -0))) {
      throw new TypeError("季度资料不能无损序列化非有限数或负零。");
    }
    return item;
  }, spaces);
}

function sourceScope(data: unknown): QuarterCopySource {
  const { library, id, version, rawSha256 } = quarterRecord(data,
    ["library", "id", "version"], "原季度图来源", ["rawSha256"]);
  if (!validId(library) || !validId(id) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    throw new TypeError("需要核对原季度图的工作库、作品和版本。");
  }
  if (rawSha256 !== undefined && (typeof rawSha256 !== "string" || !/^[a-f0-9]{64}$/.test(rawSha256))) {
    throw new TypeError("原季度图的 UTF-8 摘要无效。");
  }
  return { library, id, version, ...(rawSha256 === undefined ? {} : { rawSha256 }) };
}

function ordinal(value: unknown, count: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= count;
}

function measureNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e15 && !Object.is(value, -0);
}

function readMeasures(raw: unknown): Measures {
  const { value, samples, order } = quarterRecord(raw, ["value", "samples", "order"], "原季度数值");
  if (!measureNumber(value)) throw new TypeError("季度原值须为有限数值，不能用缺测填补原观测。");
  if (samples !== null && (!measureNumber(samples) || !Number.isSafeInteger(samples) || samples < 0)) {
    throw new TypeError("样本数只支持非负整数或未登记（null），0 不是缺测。");
  }
  if (order !== null && (!measureNumber(order) || !Number.isSafeInteger(order))) {
    throw new TypeError("原观测顺序只支持整数或未登记（null）。");
  }
  return { value, samples, order };
}

function rowKey(index: number) { return "quarter-observation-" + index; }

function point(row: QuarterSnapshotRow): PlotPoint {
  const { name, provider, series, utcEpochMs, current } = row;
  return { name, provider, series, x: utcEpochMs, y: current.value,
    ...(current.samples === null ? {} : { samples: current.samples }),
    ...(current.order === null ? {} : { order: current.order }) };
}

function readRows(input: unknown, sourceCount: number): QuarterSnapshotRow[] {
  if (!Array.isArray(input) || !input.length || input.length > quarterSnapshotPointLimit) {
    throw new RangeError("季度副本只保存完整的原观测组，最多 " + quarterSnapshotPointLimit + " 条，不会截取。");
  }
  let previous = 0;
  return input.map(value => {
    const { rowId, sourceOrdinal, name, provider, series, utcEpochMs, captured, current } = quarterRecord(value,
      ["rowId", "sourceOrdinal", "name", "provider", "series", "utcEpochMs", "captured", "current"], "季度原观测");
    if (!ordinal(sourceOrdinal, sourceCount) || sourceOrdinal <= previous || rowId !== rowKey(sourceOrdinal) ||
        typeof name !== "string" || typeof provider !== "string" || typeof series !== "string" || !measureNumber(utcEpochMs)) {
      throw new TypeError("原 UTC 坐标、原记录顺序或稳定行身份无效，不会按显示位置换绑。");
    }
    previous = sourceOrdinal;
    return { rowId, sourceOrdinal, name, provider, series, utcEpochMs, captured: readMeasures(captured), current: readMeasures(current) };
  });
}

function normalize(input: unknown): QuarterSnapshot {
  const { type, version, chart, origin, observations } = quarterRecord(input, ["type", "version", "chart", "origin", "observations"], "原季度快照");
  if (type !== quarterSnapshotType || version !== 1) throw new TypeError("需要完整的私有季度快照 v1。");
  const { source, sourceCount, choice, groups } = quarterRecord(origin,
    ["source", "sourceCount", "choice", "groups"], "季度来源范围");
  const scope = sourceScope(source), requested = readQuarterChoice(choice);
  if (!ordinal(sourceCount, quarterSourcePointLimit)) throw new TypeError("原季度观测总量无效。");
  const rows = readRows(observations, sourceCount);
  const expected = quarterScopeRoster(rows)[requested.mode];
  if (!sameDocumentValue<unknown>(groups, expected) ||
      !sameDocumentValue(requested.firstObservations, expected.map(group => group.firstObservation))) {
    throw new TypeError("完整季度组、原首条顺序或数量与框选不一致。");
  }
  const info = quarterRecord(chart, ["title", "description", "source", "referenceUrl", "x", "y", "quarterAggregation"],
    "季度原图设置", ["seriesRole"]);
  const valid = readNativeQuarterSource(json({ kind: "quarter", ...info, points: rows.map(point) }));
  return { type, version, chart: valid.chart, origin: {
    source: scope, sourceCount, choice: requested, groups: expected,
  }, observations: rows };
}

export function readQuarterSnapshot(text: string): QuarterSnapshot {
  return normalize(quarterJson(text, quarterSnapshotBytes, "季度副本"));
}

export function serializeQuarterSnapshot(input: QuarterSnapshot): string {
  const text = json(normalize(input), 2);
  if (new TextEncoder().encode(text).length > quarterSnapshotBytes) throw new RangeError("完整季度副本超过大小上限，不会截取原观测。");
  return text;
}

/** Preserve the full original record groups in source order; never back-fill from a quarterly bar. */
export function createQuarterSnapshot(raw: string, from: QuarterCopySource, selection: QuarterChoice): QuarterSnapshot {
  const source = sourceScope(from), choice = readQuarterChoice(selection);
  const { chart, points, roster } = readNativeQuarterSource(raw);
  const selected = new Set(choice.firstObservations);
  const groups = roster[choice.mode].filter(group => selected.has(group.firstObservation));
  if (selected.size !== groups.length) throw new TypeError("所选完整季度组已变化，不会按同名或柱的位置替代。");
  if (groups.reduce((n, group) => n + group.total, 0) > quarterSnapshotPointLimit) {
    throw new RangeError("所选完整组超过 " + quarterSnapshotPointLimit + " 条；应改变组范围，不能抽样。");
  }
  const groupsByKey = new Set(groups.map(group => quarterGroupKey(choice.mode, group.series ?? "", group.utcStart ?? 0)));
  const observations = points.flatMap(({ x, y, name, provider, series, samples, order }, i) => {
    if (!groupsByKey.has(quarterGroupKey(choice.mode, series, quarterStartUtc(x)))) return [];
    const values = { value: y, samples: samples ?? null, order: order ?? null };
    return [{ rowId: rowKey(i + 1), sourceOrdinal: i + 1, name, provider, series, utcEpochMs: x,
      captured: values, current: { ...values } }];
  });
  const snapshot: QuarterSnapshot = { type: quarterSnapshotType, version: 1, chart, observations,
    origin: { source, sourceCount: points.length, choice, groups } };
  return readQuarterSnapshot(serializeQuarterSnapshot(snapshot));
}

/** A public quarterly result is a separate derived table, never a pretend native points file. */
export function projectQuarterSnapshot(value: QuarterSnapshot): PublicQuarterProjection {
  const { chart, observations } = normalize(value);
  return { type: quarterProjectionType, version: 1, timeZone: "UTC", chart,
    ...aggregateQuarterObservations(observations.map(point), chart.quarterAggregation) };
}

export function serializeQuarterProjection(value: QuarterSnapshot): string {
  return json(projectQuarterSnapshot(value), 2);
}

export class QuarterSourceConflict extends Error {}

export function assertQuarterSnapshotUpdate(before: QuarterSnapshot, after: QuarterSnapshot): void {
  const original = normalize(before), changed = normalize(after);
  const fixed = (snapshot: QuarterSnapshot) => ({
    chart: snapshot.chart, origin: snapshot.origin,
    rows: snapshot.observations.map(({ current, ...row }) => { void current; return row; }),
  });
  if (!sameDocumentValue(fixed(original), fixed(changed))) {
    throw new QuarterSourceConflict("原 UTC、原值、标题出处、轴、聚合或所选原组不能改写；只修改当前原观测。");
  }
}

type ActiveQuarterHead = { id: string; version: number; trashed: boolean; body: Record<string, unknown> };

/** The authenticated active head must come from the caller's original store transaction.
 * The supplied digest function, when needed, must digest the exact UTF-8 bytes. */
export function assertQuarterSnapshotSource(target: QuarterSnapshot, library: unknown,
  head: ActiveQuarterHead | null, digest?: (raw: Uint8Array) => string): void {
  const checked = normalize(target), { source, choice } = checked.origin;
  if (!validId(library) || library !== source.library || !head || head.id !== source.id ||
      head.version !== source.version || head.trashed !== false || head.body.id !== source.id ||
      head.body.kind !== "chart" || typeof head.body.document !== "string") {
    throw new QuarterSourceConflict("原工作库、季度图或活动原版本已变化，不能核准副本。");
  }
  let rebuilt: QuarterSnapshot;
  try {
    const bytes = quarterSourceUtf8(head.body.document);
    if (source.rawSha256 && (!digest || digest(bytes) !== source.rawSha256)) throw new TypeError("原 UTF-8 字节不一致。");
    rebuilt = createQuarterSnapshot(head.body.document, source, choice);
  } catch {
    throw new QuarterSourceConflict("不能核对原 UTF-8 字节、季度口径或完整来源组。");
  }
  if (!sameDocumentValue(rebuilt, checked)) throw new QuarterSourceConflict("副本与原始日期、数值及完整季度组选取不一致。");
}
