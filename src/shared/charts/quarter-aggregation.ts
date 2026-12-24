import type { PlotPoint } from "./chart-spec";

export type QuarterMethod = "sum" | "median";
type QuarterPoint = Pick<PlotPoint, "x" | "y" | "series">;

export interface QuarterAggregatedRow {
  utcStart: number;
  label: string;
  values: (number | null)[];
  observationCounts: number[];
}

/** QuarterView uses Date's UTC calendar; don't use Date.UTC(year, ...) (years 0–99 differ). */
export function quarterStartUtc(timestamp: number): number {
  if (!Number.isFinite(timestamp) || Math.abs(timestamp) > 1e15 || Object.is(timestamp, -0)) {
    throw new RangeError("原日期坐标必须是可完整保留的 UTC 毫秒数。");
  }
  return nativeQuarterStart(timestamp);
}

function nativeQuarterStart(timestamp:number):number{
  const date=new Date(timestamp);
  date.setUTCHours(0,0,0,0);
  return date.setUTCMonth(Math.floor(date.getUTCMonth()/3)*3,1);
}

export function quarterLabelUtc(timestamp: number): string {
  const date = new Date(timestamp);
  return date.getUTCFullYear() + " Q" + (Math.floor(date.getUTCMonth() / 3) + 1);
}

/** The existing QuarterView rule: exact series label, UTC buckets, sorted JS sum,
 * or odd/even median. Other raw observation attributes never act as weights. */
export function aggregateQuarterObservations(points: readonly QuarterPoint[], method: QuarterMethod):
  { series: string[]; quarters: QuarterAggregatedRow[] } {
  if (method !== "sum" && method !== "median") throw new TypeError("需要明确的季度求和或中位数规则。");
  if (points.length > 500) throw new RangeError("季度派生图不能截取原观测。");
  if (points.length && Math.max(...points.map(point => point.x)) - Math.min(...points.map(point => point.x)) > 200 * 366 * 86400000) {
    throw new RangeError("季度图原日期范围超过 200 年。");
  }
  for (const point of points) {
    quarterStartUtc(point.x);
    if (!Number.isFinite(point.y) || Math.abs(point.y) > 1e15 || Object.is(point.y, -0)) {
      throw new RangeError("季度原始数值超出可保留范围。");
    }
  }
  return aggregateNativeQuarterSeries(points,method);
}

/** Ordinary legacy rendering continues its established calendar/numeric behavior.
 * Private creation uses the guarded entry above. Both use one aggregation. */
export function aggregateNativeQuarterSeries(points:readonly QuarterPoint[],method:QuarterMethod):
  {series:string[];quarters:QuarterAggregatedRow[]}{
  const series = [...new Set(points.map(point => point.series))].sort();
  const bins = new Map<number, Map<string, number[]>>();
  for (const point of points) {
    const utc = nativeQuarterStart(point.x), quarter = bins.get(utc) ?? new Map<string, number[]>();
    const members = quarter.get(point.series) ?? [];
    members.push(point.y);
    quarter.set(point.series, members);
    bins.set(utc, quarter);
  }
  const times = [...bins.keys()].sort((a, b) => a - b);
  const quarters: QuarterAggregatedRow[] = [];
  // QuarterView preserves empty quarters between earliest and latest selected observations.
  for (let time = times[0]; time <= times[times.length - 1];) {
    const observationCounts: number[] = [];
    const values = series.map(group => {
      const members = bins.get(time)?.get(group)?.slice().sort((a, b) => a - b);
      observationCounts.push(members?.length ?? 0);
      if (!members?.length) return null;
      if (method === "sum") return members.reduce((sum, value) => sum + value, 0);
      const middle = Math.floor(members.length / 2);
      return members.length % 2 ? members[middle] : (members[middle - 1] + members[middle]) / 2;
    });
    quarters.push({ utcStart: time, label: quarterLabelUtc(time), values, observationCounts });
    const next = new Date(time);
    time = next.setUTCMonth(next.getUTCMonth() + 3, 1);
  }
  return { series, quarters };
}
