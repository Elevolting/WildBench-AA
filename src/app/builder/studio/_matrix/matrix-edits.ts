import type { MatrixDraft } from "../../matrix-store";
import type { MetricRow } from "../../chart-library/chart-spec";

export function indexAfterRemoval(index: number | null, removed: number): number | null {
  if (index === null || index === removed) return null;
  return index > removed ? index - 1 : index;
}

export function withoutMeasure(current: MatrixDraft, index: number): MatrixDraft {
  const pair = current.appearance.overlayPair;
  const base = indexAfterRemoval(pair?.base ?? null, index);
  const enhanced = indexAfterRemoval(pair?.enhanced ?? null, index);
  return {
    ...current,
    spec: {
      ...current.spec,
      measures: current.spec.measures.filter((_, idx) => idx !== index),
      rows: current.spec.rows.map((row) => ({ ...row, values: row.values.filter((_, idx) => idx !== index) })),
    },
    ...(current.publicMeasurements && { publicMeasurements: current.publicMeasurements.filter(c => c.columnId !== current.columnIds?.[index]) }),
    ...(current.columnIds && { columnIds: current.columnIds.filter((_, idx) => idx !== index) }),
    weights: current.weights.filter((_, idx) => idx !== index),
    appearance: {
      ...current.appearance,
      ...(current.appearance.cellDisplay && { cellDisplay: current.appearance.cellDisplay.filter(item => item.column !== current.columnIds?.[index]) }),
      ...(current.appearance.columnUnitLabels && { columnUnitLabels: Object.fromEntries(
        Object.entries(current.appearance.columnUnitLabels).filter(([id]) => id !== current.columnIds?.[index])) }),
      overlayPair: base === null || enhanced === null ? undefined : { base, enhanced },
      participation: Object.fromEntries(Object.entries(current.appearance.participation).flatMap(([key, rows]) => {
        const nextIndex = indexAfterRemoval(Number(key), index);
        return nextIndex === null || rows === undefined ? [] : [[nextIndex, rows]];
      })),
      posterSettings: {
        ...current.appearance.posterSettings,
        overviewMetricIndex: indexAfterRemoval(current.appearance.posterSettings.overviewMetricIndex, index),
      },
    },
  };
}

export function withoutRow(current: MatrixDraft, index: number): MatrixDraft {
  const { appearance } = current;
  const rowColorOverrides = Object.fromEntries(
    Object.entries(appearance.rowColorOverrides).flatMap(([key, color]) => {
      const nextIndex = indexAfterRemoval(Number(key.slice(4)), index);
      return nextIndex === null ? [] : [[`row-${nextIndex}`, color]];
    }),
  );
  return {
    ...current,
    ...(current.publicMeasurements && { publicMeasurements: current.publicMeasurements.filter(c => c.rowId !== current.rowIds?.[index]) }),
    ...(current.rowIds && { rowIds: current.rowIds.filter((_, idx) => idx !== index) }),
    spec: { ...current.spec, rows: current.spec.rows.filter((_, idx) => idx !== index) },
    appearance: {
      ...appearance, rowColorOverrides,
      ...(appearance.cellDisplay && { cellDisplay: appearance.cellDisplay.filter(item => item.row !== current.rowIds?.[index]) }),
      ...(appearance.waterfallPair && { waterfallPair: [
        indexAfterRemoval(appearance.waterfallPair[0], index),
        indexAfterRemoval(appearance.waterfallPair[1], index),
      ] as const }),
      ...(appearance.baselineIndex !== undefined && {
        baselineIndex: indexAfterRemoval(appearance.baselineIndex, index),
      }),
      ...(appearance.radarRows && { radarRows: appearance.radarRows.flatMap(row => {
        const next = indexAfterRemoval(row, index);
        return next === null ? [] : [next];
      }) }),
      participation: Object.fromEntries(Object.entries(appearance.participation).flatMap(([metricIndex, rows]) => {
        if (rows === undefined) return [];
        const remaining = rows.flatMap(rowIndex => {
          const nextIndex = indexAfterRemoval(rowIndex, index);
          return nextIndex === null ? [] : [nextIndex];
        });
        return [[metricIndex, remaining]];
      })),
      protagonistIndex: indexAfterRemoval(appearance.protagonistIndex, index),
      comparisonIndex: indexAfterRemoval(appearance.comparisonIndex, index),
    },
  };
}

export function mergeMatrixRow(row: MetricRow, name: string | undefined, provider: string | undefined,
  edits: readonly (number | null | undefined)[]): MetricRow {
  if (edits.length !== row.values.length) throw new RangeError("模型分数与当前指标列数量不一致。");
  return {
    ...row,
    name: name ?? row.name,
    provider: provider ?? row.provider,
    group: provider !== undefined && provider !== row.provider ? provider : row.group,
    values: row.values.map((value, index) => edits[index] === undefined ? value : edits[index]),
  };
}

export type MatrixRowAction = "before" | "after" | "duplicate" | "up" | "down";
export function matrixRowAction(current: MatrixDraft, rowId: string, action: MatrixRowAction, newId?: string): MatrixDraft {
  const ids=current.rowIds;
  const index=ids?.indexOf(rowId)??-1;
  if(!ids||ids.length!==current.spec.rows.length||new Set(ids).size!==ids.length||index<0)
    throw new TypeError("未找到同一行，或行标识已变化。");
  const existing=current.spec.rows[index];
  const order=ids.map((id,i)=>({id, row:current.spec.rows[i], prior:i as number|null}));
  if(action==="up"||action==="down"){
    const adjacent=index+(action==="up"?-1:1);
    if(!order[adjacent])return current;
    [order[index],order[adjacent]]=[order[adjacent],order[index]];
  } else {
    if(!newId||ids.includes(newId)) throw new TypeError("新行必须有独立标识。");
    if(order.length>=1000) throw new RangeError("对比表最多允许 1000 行。");
    const row=action==="duplicate"?{...existing,values:[...existing.values]}:
      {name:`新模型 ${order.length+1}`,provider:existing.provider,group:existing.group,values:current.spec.measures.map(()=>null),publicApi:null};
    order.splice(action==="before"?index:index+1,0,{id:newId,row,prior:null});
  }
  const positions=new Map(order.flatMap(({prior},n)=>prior===null?[]:[[prior,n] as const]));
  const remap=(before:number|null)=>before===null?null:positions.get(before)??null;
  const remapList=(before:readonly number[])=>before.flatMap(prior=>positions.has(prior)?[positions.get(prior)!]:[]);
  const {appearance}=current;
  const colors=Object.fromEntries(Object.entries(appearance.rowColorOverrides).flatMap(([key,color])=>{
    const next=remap(Number(key.slice(4)));
    return next===null?[]:[[`row-${next}`,color]];
  }));
  return {...current,rowIds:order.map(item=>item.id),spec:{...current.spec,rows:order.map(item=>item.row)},appearance:{
    ...appearance,rowColorOverrides:colors,protagonistIndex:remap(appearance.protagonistIndex),comparisonIndex:remap(appearance.comparisonIndex),
    ...(appearance.waterfallPair&&{waterfallPair:[remap(appearance.waterfallPair[0]),remap(appearance.waterfallPair[1])] as const}),
    ...(appearance.baselineIndex!==undefined&&{baselineIndex:remap(appearance.baselineIndex)}),
    ...(appearance.radarRows&&{radarRows:remapList(appearance.radarRows)}),
    participation:Object.fromEntries(Object.entries(appearance.participation).flatMap(([key,rows])=>rows===undefined?[]:[[key,remapList(rows)]])),
  }};
}
