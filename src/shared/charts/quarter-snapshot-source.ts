import { readDocumentJson, sameDocumentValue } from "../document-json";
import { readChartDocument } from "./chart-document";
import type { ChartInfo, PlotPoint, XYChartSpec } from "./chart-spec";
import { quarterLabelUtc, quarterStartUtc, type QuarterMethod } from "./quarter-aggregation";

export const quarterSourcePointLimit = 500; // Existing native reader bound.
export const quarterSourceByteLimit = 4 * 1024 * 1024;

export type QuarterChartInfo = ChartInfo & Pick<XYChartSpec, "x" | "y" | "seriesRole"> & { quarterAggregation: QuarterMethod };
export type QuarterChoice = { mode: "series" | "quarters" | "series-quarters"; firstObservations: readonly number[] };

type QuarterGroup = {
  firstObservation: number;
  total: number;
  series?: string;
  utcStart?: number;
};
export interface QuarterScopeRoster { series: QuarterGroup[]; quarters: QuarterGroup[]; "series-quarters": QuarterGroup[] }

export function quarterRecord(raw: unknown, required: readonly string[], label: string,
  optional: readonly string[] = []): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !required.every(key => Object.hasOwn(raw, key)) ||
      Object.keys(raw).some(key => !required.includes(key) && !optional.includes(key))) {
    throw new TypeError(label + "缺少字段或含有未知字段。");
  }
  return raw as Record<string, unknown>;
}

export function quarterJson(text: string, limit: number, label: string) {
  if (new TextEncoder().encode(text).length > limit) throw new RangeError(label + "超出可完整保存的大小，不截取原始观测。");
  const value = readDocumentJson(text);
  const objects: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") objects.push(new Set());
    else if (match[0] === "}") objects.pop();
    else if (match[1]) {
      const field: string = JSON.parse(match[0].slice(0, -match[1].length));
      const active = objects.at(-1);
      if (active?.has(field)) throw new TypeError(label + "包含重复字段。");
      active?.add(field);
    }
  }
  return value;
}

export function quarterSourceUtf8(text: string): Uint8Array {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > quarterSourceByteLimit || new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) !== text) {
    throw new TypeError("原季度图不是可逐字核对的 UTF-8，或超过完整原图上限。");
  }
  return bytes;
}

export function readQuarterChoice(value: unknown): QuarterChoice {
  const { mode, firstObservations } = quarterRecord(value, ["mode", "firstObservations"], "季度框选");
  if ((mode !== "series" && mode !== "quarters" && mode !== "series-quarters") || !Array.isArray(firstObservations) ||
      !firstObservations.length || firstObservations.length > quarterSourcePointLimit) {
    throw new TypeError("请明确选择完整系列、完整 UTC 季度或其中完整的系列季度组。");
  }
  const ordinals = Array.from(firstObservations);
  if (ordinals.some((n, i) => !Number.isSafeInteger(n) || n < 1 || n > quarterSourcePointLimit || (i > 0 && n <= ordinals[i - 1]))) {
    throw new TypeError("所选组的原首条序号须按原序且不重复。");
  }
  return { mode, firstObservations: ordinals };
}

export function quarterGroupKey(mode: QuarterChoice["mode"], series: string, utcStart: number): string {
  return mode === "series" ? JSON.stringify([series]) :
    mode === "quarters" ? JSON.stringify([utcStart]) : JSON.stringify([series, utcStart]);
}

export function quarterScopeRoster(rows: readonly { sourceOrdinal: number; series: string; utcEpochMs: number }[]): QuarterScopeRoster {
  const modes = ["series", "quarters", "series-quarters"] as const;
  const selection = new Map(modes.map(mode => [mode, new Map<string, QuarterGroup>()]));
  for (const row of rows) {
    const start = quarterStartUtc(row.utcEpochMs);
    for (const mode of modes) {
      const groups = selection.get(mode)!;
      const key = quarterGroupKey(mode, row.series, start);
      const group = groups.get(key) ?? { firstObservation: row.sourceOrdinal, total: 0,
        ...(mode !== "quarters" && { series: row.series }), ...(mode !== "series" && { utcStart: start }) };
      group.total++;
      groups.set(key, group);
    }
  }
  const keys = (mode: QuarterChoice["mode"]) => [...selection.get(mode)!.values()];
  return { series: keys("series"), quarters: keys("quarters"), "series-quarters": keys("series-quarters") };
}

export function quarterScopeLabel(group: QuarterGroup): string {
  return [group.series, group.utcStart === undefined ? undefined : quarterLabelUtc(group.utcStart)].filter(part => part !== undefined).join(" · ");
}

/** Accept actual saved quarter points, not a plotted bucket data set or another chart format.
 * Library appearance is deliberately out of scope of the observation copy. */
export function readNativeQuarterSource(text: string):
  { chart: QuarterChartInfo; points: PlotPoint[]; roster: QuarterScopeRoster } {
  const input = quarterJson(text, quarterSourceByteLimit, "原季度图");
  if (!input || typeof input !== "object" || Array.isArray(input) || input.kind !== "quarter" || !Array.isArray(input.points)) {
    throw new TypeError("需要原生季度图的原始日期观测，不能从汇总柱或派生表倒填。");
  }
  const { spec } = readChartDocument(text);
  if (spec.kind !== "quarter" || (spec.quarterAggregation !== "sum" && spec.quarterAggregation !== "median")) {
    throw new TypeError("原季度图必须明确求和或中位数口径。");
  }
  const { libraryAppearance, ...raw } = input;
  void libraryAppearance;
  if (!sameDocumentValue<unknown>(raw, spec)) throw new TypeError("原季度图含不能无损保留的观测字段或作者文字。");
  if (spec.points.some(p => [p.x, p.y, p.samples, p.order].some(value => Object.is(value, -0)))) {
    throw new TypeError("原季度观测含负零，不会被改成普通 0。");
  }
  const { kind, points, quarterAggregation, thresholdHistory, calibrationObservations, ...info } = spec;
  void kind; void thresholdHistory; void calibrationObservations;
  const roster = quarterScopeRoster(points.map((p, i) => ({ sourceOrdinal: i + 1, series: p.series, utcEpochMs: p.x })));
  return { chart: { ...info, quarterAggregation }, points, roster };
}
