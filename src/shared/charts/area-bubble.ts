import {observationPosition as at} from "./linear-observation-position";

export type BubbleObservation = {
  id: string; name: string; provider: string; x: number | null; y: number | null; area: number | null;
};
type Complete = BubbleObservation & { x: number; y: number; area: number };
function complete(r: BubbleObservation): r is Complete { return r.x !== null && r.y !== null && r.area !== null; }
export function bubbleProjection(rows: readonly BubbleObservation[], xReversed: boolean, yReversed: boolean) {
  const visible: Complete[] = [];
  for (const row of rows) {
    for (const v of [row.x, row.y, row.area]) if (v !== null && (!Number.isFinite(v) || Math.abs(v) > 1e15)) throw new RangeError("气泡观测须为有限数值或 null。");
    if (row.area !== null && row.area < 0) throw new RangeError("面积量不能为负。");
    if (complete(row)) visible.push(row);
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, maxArea = 0;
  for (const r of visible) {
    minX = Math.min(minX, r.x); maxX = Math.max(maxX, r.x);
    minY = Math.min(minY, r.y); maxY = Math.max(maxY, r.y);
    maxArea = Math.max(maxArea, r.area);
  }
  return {
    omitted: rows.length - visible.length,
    domain: visible.length ? { minX, maxX, minY, maxY } : null,
    maxArea,
    points: visible.map(row => ({ row,
      x: at(row.x, minX, maxX, xReversed), y: at(row.y, minY, maxY, yReversed),
      // sqrt before dividing avoids premature underflow of a tiny ratio.
      radius: row.area && maxArea ? Math.sqrt(row.area) / Math.sqrt(maxArea) : 0 })),
  };
}

// Missing coordinates can conceal a positive raw area; describe only drawable rows.
export function bubbleZeroAreaNotice(p: Pick<ReturnType<typeof bubbleProjection>, "domain" | "maxArea">): string | null {
  return p.domain && p.maxArea === 0 ? "所有可绘观测的面积均为 0，以十字表示；没有正面积圆" : null;
}
