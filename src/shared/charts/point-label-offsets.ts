type ObservationIdentity = {
  name: string;
  provider: string;
  series: string;
  x: number;
  y: number;
  order?: number;
};
export const POINT_LABEL_LIMIT = 50;
export type PointLabelOffset = { key: string; dx: number; dy: number };

export function pointLabelKey(p: ObservationIdentity): string {
  return JSON.stringify([p.provider,p.series,p.name,p.x,p.y,p.order ?? null]);
}

export function editablePointLabels<T extends ObservationIdentity>(points: readonly T[]) {
  const keys = points.map(pointLabelKey);
  const counts = new Map<string,number>();
  for (const key of keys) counts.set(key,(counts.get(key) ?? 0) + 1);
  return points.map((point,n) => ({ point, key: counts.get(keys[n]) === 1 ? keys[n] : null }));
}

export function readPointLabelOffsets(raw: unknown, points: readonly ObservationIdentity[]): PointLabelOffset[] {
  const allowed = new Set(editablePointLabels(points).flatMap(({key}) => key === null ? [] : [key]));
  if (!Array.isArray(raw) || raw.length > Math.min(allowed.size, POINT_LABEL_LIMIT)) throw new TypeError("标签位置数量或格式无效。");
  const used = new Set<string>();
  return raw.map((item: unknown) => {
    if (!item || typeof item !== "object") throw new TypeError("标签位置无效。");
    const { key, dx, dy } = item as Partial<PointLabelOffset>;
    const offset = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && Math.abs(n) <= 1000;
    if (typeof key !== "string" || !allowed.has(key) || used.has(key) || !offset(dx) || !offset(dy)) {
      throw new TypeError("标签已失去对应观测，或位置超界。");
    }
    used.add(key);
    return { key, dx: dx === 0 ? 0 : dx, dy: dy === 0 ? 0 : dy };
  });
}

export function keepPointLabelOffsets(offsets: readonly PointLabelOffset[], points: readonly ObservationIdentity[]): PointLabelOffset[] {
  const allowed = new Set(editablePointLabels(points).map(target => target.key));
  return offsets.filter(item => allowed.has(item.key));
}

/** Gallery cards with original point labels, not derived series-end labels. */
export function pointLabelSource(spec: import("./chart-spec").ChartSpec) {
  if (spec.kind === "scatter" || spec.kind === "frontier" || spec.kind === "linked") return spec.points;
  return undefined;
}
