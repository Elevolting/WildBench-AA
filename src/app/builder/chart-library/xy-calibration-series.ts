import type { PlotPoint } from "../../../shared/charts/chart-spec";

/** Same partition as calibrationPoints, minus the bin. Authored series text is
 * a label, not a model identifier. The display names never go into a document. */
export function calibrationPlotSeries(points: readonly PlotPoint[]) {
  const key = (point: PlotPoint) => JSON.stringify([point.name, point.provider, point.series]);
  const first = new Map<string, PlotPoint>();
  const count = new Map<string, number>();
  for (const point of points) {
    const id = key(point);
    if (first.has(id)) continue;
    first.set(id, point);
    count.set(point.series, (count.get(point.series) ?? 0) + 1);
  }
  // Reserve even an authored name that happens to look like a qualification.
  const used = new Set(count.keys());
  const labels = new Map<string, string>();
  for (const id of [...first.keys()].sort()) {
    const point = first.get(id)!;
    if (count.get(point.series) === 1) { labels.set(id, point.series); continue; }
    const qualified = point.series + " · " + point.name + "（" + point.provider + "）";
    let label = qualified, suffix = 2;
    while (used.has(label)) label = qualified + " · 身份 " + suffix++;
    used.add(label);
    labels.set(id, label);
  }
  return { key, labels, collides: labels.size > count.size };
}
