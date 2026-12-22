import { pointLabelKey } from "../../shared/charts/point-label-offsets";
import type { PlotPoint } from "../../shared/charts/chart-spec";

/** Exact coincident original records only. These qualifiers are view text;
 * they never rename a model, alter a mark's coordinates, or form a saved key. */
export function coincidentPointQualifiers(points: readonly PlotPoint[]) {
  const groups = new Map<string, Map<string, PlotPoint>>();
  for (const point of points) {
    const position = JSON.stringify([point.name, point.x, point.y]);
    const group = groups.get(position) ?? new Map<string, PlotPoint>();
    group.set(pointLabelKey(point), point);
    groups.set(position, group);
  }
  const qualifiers = new Map<string, string>();
  for (const group of groups.values()) {
    const providers = new Map<string, Set<string>>();
    for (const point of group.values()) {
      const series = providers.get(point.provider) ?? new Set<string>();
      series.add(point.series);
      providers.set(point.provider, series);
    }
    if (providers.size < 2 && (providers.values().next().value?.size ?? 0) < 2) continue;
    for (const [key, point] of group) {
      qualifiers.set(key, providers.get(point.provider)!.size < 2
        ? point.provider : point.provider + "（系列 " + point.series + "）");
    }
  }
  return qualifiers;
}

type LabelRect = { x: number; y: number; width: number };
type PlotRect = { left: number; top: number; width: number; height: number };
const gutter = 4;

/** Respect the requested position if legible. Otherwise try the nearest clear
 * row, then an adjacent side. The input position is never stored back. */
export function separateCoincidentLabel(label: LabelRect, used: readonly LabelRect[], plot: PlotRect, height: number) {
  const intersects = ({ x, y }: { x: number; y: number }) => used.some(other =>
    x < other.x + other.width + gutter && x + label.width + gutter > other.x &&
    y < other.y + height + gutter && y + height + gutter > other.y);
  if (!intersects(label)) return { x: label.x, y: label.y };
  const nearest = (values: number[], position: number) => [...new Set(values)].sort((a, b) =>
    Math.abs(a - position) - Math.abs(b - position) || a - b);
  const ys = nearest(used.flatMap(other => [other.y - height - gutter, other.y + height + gutter]), label.y)
    .filter(y => y >= plot.top && y + height <= plot.top + plot.height);
  const xs = nearest(used.flatMap(other => [other.x - label.width - gutter, other.x + other.width + gutter]), label.x)
    .filter(x => x >= plot.left && x + label.width <= plot.left + plot.width);
  for (const y of ys) if (!intersects({ x: label.x, y })) return { x: label.x, y };
  for (const x of xs) for (const y of [label.y, ...ys]) if (!intersects({ x, y })) return { x, y };
  return { x: label.x, y: label.y };
}
