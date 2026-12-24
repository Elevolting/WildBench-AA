import {observationPosition as at} from "./linear-observation-position";

export type BandObservation = { id: string; name: string; provider: string; x: number;
  low: number | null; value: number | null; high: number | null; breakBefore?: boolean };

export function checkBandObservation(r: Pick<BandObservation,"x"|"low"|"value"|"high">, label = "观测") {
  if (typeof r.x !== "number" || !Number.isFinite(r.x) || Math.abs(r.x) > 1e15) throw new TypeError(label + " 的 X 须为可定位的有限数值。");
  for (const v of [r.low,r.value,r.high]) if (v !== null && (!Number.isFinite(v) || Math.abs(v) > 1e15)) throw new TypeError(label + " 的纵值须为有限数值或显式 null。");
  if ((r.low !== null && r.high !== null && r.low > r.high) || (r.value !== null && ((r.low !== null && r.low > r.value) || (r.high !== null && r.value > r.high)))) {
    throw new RangeError(label + " 须满足已知下界 ≤ 已知中值 ≤ 已知上界。");
  }
}

/** Sorted projection of a single series. Independent missing channels break
 * only the affected geometry; an explicit break starts a segment in both. */
export function bandProjection(rows: readonly BandObservation[], xReversed: boolean, yReversed: boolean) {
  const sorted = [...rows].sort((a,b) => a.x-b.x);
  let minY = Infinity, maxY = -Infinity, unpairedMin = Infinity, unpairedMax = -Infinity;
  function includeY(v:number) {minY=Math.min(minY,v);maxY=Math.max(maxY,v);}
  for (let i=0;i<sorted.length;i++) {
    const r = sorted[i]; checkBandObservation(r);
    if (i && r.x === sorted[i-1].x) throw new RangeError("同一条区间带折线不能有重复 X；请在可视化表中更正位置。");
    // Only the median and same-row paired bounds are drawn. A one-sided
    // interval is still original data, but cannot set a scale for invisible ink.
    if (r.value!==null) includeY(r.value);
    if (r.low!==null && r.high!==null) {includeY(r.low);includeY(r.high);}
    else {
      const one=r.low??r.high;
      if(one!==null){unpairedMin=Math.min(unpairedMin,one);unpairedMax=Math.max(unpairedMax,one);}
    }
  }
  const minX = sorted[0]?.x ?? 0, maxX = sorted.at(-1)?.x ?? 0;
  const lines: {id:string;x:number;y:number}[][]=[];
  const bands: {id:string;x:number;low:number;high:number}[][]=[];
  let lineGap=true, bandGap=true;
  for (const r of sorted) {
    if (r.breakBefore) { lineGap=true; bandGap=true; }
    const x=at(r.x,minX,maxX,xReversed);
    if (r.value===null) lineGap=true;
    else {
      if (lineGap) lines.push([]);
      lines[lines.length-1].push({id:r.id,x,y:at(r.value,minY,maxY,yReversed)}); lineGap=false;
    }
    if (r.low===null || r.high===null) bandGap=true;
    else {
      if (bandGap) bands.push([]);
      bands[bands.length-1].push({id:r.id,x,low:at(r.low,minY,maxY,yReversed),high:at(r.high,minY,maxY,yReversed)}); bandGap=false;
    }
  }
  const partialOutsideScale=unpairedMin<minY || unpairedMax>maxY;
  return {sorted,lines,bands,partialOutsideScale,domain:sorted.length && Number.isFinite(minY) ? {minX,maxX,minY,maxY} : null};
}

/** Explain only scales that a non-plotted bound would otherwise change.
 * In-range partial values, complete works and entirely missing data keep
 * their existing descriptions; never silently drop the recorded bound. */
export function bandPartialScaleNotice(p:ReturnType<typeof bandProjection>):string {
  if(!p.partialOutsideScale)return "";
  return p.domain ? "未配对的单侧界值保留在明细，不延长纵轴；纵轴按已绘中值和完整区间确定。"
    : "只有单侧界值，没有可绘中值或同一行成对的上下界。中线与区间带不绘；已知原值保留在明细。";
}
