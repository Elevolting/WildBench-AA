import type { ChartSpec } from "./chart-spec";
export type NativeObservationKind = "histogram" | "bullet" | "area-bubble" | "band-line";
export type NativeObservationSpec = Extract<ChartSpec, {kind: NativeObservationKind}>;
export function isNativeObservationSpec(spec: ChartSpec): spec is NativeObservationSpec {
  return spec.kind==="histogram" || spec.kind==="bullet" || spec.kind==="area-bubble" || spec.kind==="band-line";
}
export const nativeNumericFields = {
  histogram: [["value","原观测值"]],
  bullet: [["actual","实际值"],["target","目标值"]],
  "area-bubble": [["x","X 值"],["y","Y 值"],["area","面积量"]],
  "band-line": [["x","X 值"],["low","下界"],["value","中值"],["high","上界"]],
} as const;
export function orderFields(spec:NativeObservationSpec): readonly (readonly [string,string])[] {
  return [["name","名称"],["provider","厂商"],...nativeNumericFields[spec.kind]];
}

/** Order a draft view only. Equal fields follow their previous order and
 * null/unfinished numeric cells stay last in BOTH directions. */
export function observationOrder(spec:NativeObservationSpec, field:string, descending:boolean): number[] {
  if (!orderFields(spec).some(([key])=>key===field)) throw new RangeError("当前图型没有此排序字段。");
  function getAt(i:number):number|string|null {
    const v:unknown=Reflect.get(spec.rows[i],field);
    if (typeof v==="number" && Number.isFinite(v)) return v;
    return typeof v==="string" ? v : null;
  }
  const dir=descending?-1:1;
  return spec.rows.map((_,i)=>i).sort((i,j)=>{
    const a=getAt(i), b=getAt(j);
    if(a===null || b===null) return a===null && b===null ? i-j : a===null ? 1 : -1;
    const sign=typeof a==="string" && typeof b==="string" ? a.localeCompare(b,"zh-CN") : typeof a==="number" && typeof b==="number" ? (a<b?-1:a>b?1:0) : 0;
    return sign*dir || i-j;
  });
}

/** Used for both sorting and undo. Reject deletion, duplication or a stale
 * permutation instead of accidentally replacing observations. */
export function reindexObservations(spec:NativeObservationSpec, order:readonly number[]): NativeObservationSpec {
  const n=spec.rows.length;
  if(order.length!==n || new Set(order).size!==n || Array.from(order).some(i=>!Number.isInteger(i)||i<0||i>=n)) throw new RangeError("行序与当前草稿不一致。");
  switch(spec.kind) {
    case "histogram": return {...spec,rows:order.map(i=>spec.rows[i])};
    case "bullet": return {...spec,rows:order.map(i=>spec.rows[i])};
    case "area-bubble": return {...spec,rows:order.map(i=>spec.rows[i])};
    case "band-line": return {...spec,rows:order.map(i=>spec.rows[i])};
  }
}
