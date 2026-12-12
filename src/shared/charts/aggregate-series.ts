import type { CalibrationObservation, PlotPoint } from "./chart-spec";
export type { CalibrationObservation } from "./chart-spec";

export function thresholdPoints(observations: (PlotPoint & { progress: number })[], thresholds: number[], better: "higher" | "lower", indexName: string): PlotPoint[] {
  if (!observations.length) return [];
  const ordered = [...observations].sort((a, b) => a.x - b.x);
  const cutoff = ordered[ordered.length - 1].x;
  return thresholds.flatMap((threshold) => {
    const series = `${indexName} ≥ ${threshold}`;
    const result: PlotPoint[] = [];
    let best: PlotPoint | null = null;
    for (const observation of ordered) {
      if (observation.progress < threshold) continue;
      if (best && (better === "higher" ? observation.y <= best.y : observation.y >= best.y)) continue;
      if (best && observation.x === best.x) {
        result.pop();
      }
      best = observation;
      result.push({ name: observation.name, provider: observation.provider, series, x: observation.x, y: observation.y });
    }
    if (best && best.x < cutoff) result.push({ name: best.name, provider: best.provider, series, x: cutoff, y: best.y });
    return result;
  });
}

export function calibrationPoints(observations: CalibrationObservation[]): PlotPoint[] {
  const groups = new Map<string, CalibrationObservation[]>();
  for (const observation of observations) {
    if (!Number.isFinite(observation.confidence) || observation.confidence < 0 || observation.confidence > 1) {
      throw new RangeError("confidence 必须为 0 到 1 之间的有限数。");
    }
    if (observation.correct === null) continue;
    const bin = Math.min(9, Math.floor(observation.confidence * 10));
    const key = JSON.stringify([observation.name, observation.provider, observation.series, bin]);
    const group = groups.get(key) ?? [];
    group.push(observation);
    groups.set(key, group);
  }
  return [...groups.values()].flatMap((group) => {
    if (group.length < 20) return [];
    const benchmarks = new Map<string, CalibrationObservation[]>();
    for (const observation of group) {
      const entries = benchmarks.get(observation.benchmark) ?? [];
      entries.push(observation);
      benchmarks.set(observation.benchmark, entries);
    }
    const averages = [...benchmarks.values()].map((entries) => ({
      confidence: entries.reduce((sum, item) => sum + item.confidence, 0) / entries.length,
      accuracy: entries.reduce((sum, item) => sum + Number(item.correct), 0) / entries.length,
    }));
    return [{ name: group[0].name, provider: group[0].provider, series: group[0].series,
      x: 100 * averages.reduce((sum, item) => sum + item.confidence, 0) / averages.length,
      y: 100 * averages.reduce((sum, item) => sum + item.accuracy, 0) / averages.length,
      samples: group.length }];
  }).sort((a, b) => a.series.localeCompare(b.series) || a.x - b.x);
}
