import { figureLayoutSlots, nativeMatrixFigureColumnKey, type FigureFrame, type FigureLayout } from "./figure-frame";
import { withFigureFrame } from "./figure-style";
import type { ChartMeasure } from "./charts/chart-spec";
import type { MatrixPresentation } from "./matrix-presentation";
import type { MatrixDraft } from "./matrix-document";

/** Same-dimension time units only. Decimal exponent relative to seconds. */
const units: Record<string,{factor:number;canonical:string}> = {
  ms:{factor:1e-3,canonical:"ms"}, "毫秒":{factor:1e-3,canonical:"ms"},
  s:{factor:1,canonical:"s"}, "秒":{factor:1,canonical:"s"},
  min:{factor:60,canonical:"min"}, "分钟":{factor:60,canonical:"min"},
};
export const approvedTimeUnits = ["ms","s","min"] as const;

function unit(name: string | undefined) {
  const cleaned=name?.trim().toLowerCase();
  return cleaned && Object.prototype.hasOwnProperty.call(units,cleaned)?units[cleaned]:undefined;
}

function namedTimeUnit(label: string | undefined) {
  return unit(label?.match(/[（(]([^）)]{1,15})[）)]$/u)?.[1]);
}

/** The author confirms what existing numbers mean; no amount or source is edited. */
export function registerMatrixTimeColumnUnit(draft: MatrixDraft, columnId: string, selected: string): MatrixDraft {
  if (draft.spec.kind !== "matrix" || draft.boxTransfer || draft.intervalTransfer) {
    throw new TypeError("仅普通原值矩阵可登记；专用作品须保留原单位。");
  }
  const columns = draft.columnIds ?? [], rowIds = draft.rowIds ?? [];
  const at = columns.indexOf(columnId), allowed = approvedTimeUnits.find(candidate => candidate === selected);
  if (!allowed) throw new TypeError("请明确选择原数实际使用的 ms、s 或 min。");
  if (at < 0 || columns.length !== draft.spec.measures.length || new Set(columns).size !== columns.length ||
      !rowIds.length || rowIds.length !== draft.spec.rows.length || new Set(rowIds).size !== rowIds.length) {
    throw new TypeError("原行列标识缺失或变化，请重新打开此表。");
  }
  const before = draft.spec.measures[at];
  if (before.unit !== undefined) throw new TypeError("已有登记单位，不能只改单位而不换算数值。");
  if (before.format !== "number" || before.scale !== "linear" ||
      (before.role !== undefined && before.role !== "score") || before.comparisonGroup || before.componentOf) {
    throw new TypeError("仅可为独立的线性时间数值列登记；日期、比例、对数及关联指标保留原定义。");
  }
  const named = namedTimeUnit(before.label);
  if (named && named.canonical !== allowed) {
    throw new TypeError("所选单位与指标名末尾的时间单位不一致。请核对原始记录和指标名；系统不会改写列名。");
  }
  const after = { ...before, unit: allowed };
  const presentation = migrateTimeColumnLayout(draft.presentation, columnId, before, after);
  return { ...draft, presentation,
    spec: { ...draft.spec, measures: draft.spec.measures.map((measure, index) => index === at ? after : measure) } };
}

export function realTimeUnitChange(original:string|undefined,target:string) {
  const from=unit(original),to=unit(target);
  if(!from||!to) throw new TypeError("仅允许明确的同量纲时间单位换算；不同分母、货币和未识别单位不可换算。");
  if(from.canonical===to.canonical)throw new TypeError("相同单位无需换算；保留原数据。");
  return {from:from.canonical,to:to.canonical,scale:from.factor/to.factor};
}

export function convertTimeDraftValues(values: readonly (number|null)[], original:string|undefined,target:string) {
  const conversion=realTimeUnitChange(original,target);
  return { ...conversion, values: values.map(value=>{
    if(value===null)return null;
    if(!Number.isFinite(value))throw new TypeError("发现非有限数值。");
    if(value===0)return 0;
    const next=value*conversion.scale;
    if(!Number.isFinite(next)||Math.abs(next)>1e15||next===0)throw new RangeError("合并到该单位会超出数值精度或范围。");
    return next;
  }) };
}

export function readMatrixUnitLabels(input: unknown): Record<string,string> {
  if(!input || typeof input!=="object" || Array.isArray(input))
    throw new TypeError("展示单位注记须按列保存。");
  const entries=Object.entries(input);
  if(entries.length>64)throw new RangeError("指标列展示注记过多。");
  return Object.fromEntries(entries.map(([id,value])=>{
    if(!/^[a-z0-9_-]{1,128}$/iu.test(id)|| typeof value!=="string" || !value.trim() ||
       value.trim().length>32 || /[\u0000-\u001f]/u.test(value))
      throw new TypeError("指标列展示注记无效。");
    return [id,value.trim()];
  }));
}

/** The persisted visual key contains the measure's unit. Registration and
 * conversion carry the same column's formatting into the new key in each
 * paper orientation; no index matching or unrelated style changes. */
export function migrateTimeColumnLayout(presentation: MatrixPresentation | undefined,
  columnId: string, before: ChartMeasure, after: ChartMeasure): MatrixPresentation | undefined {
  const frame = presentation?.figureStyle?.frame;
  const oldKey = nativeMatrixFigureColumnKey(columnId, before), newKey = nativeMatrixFigureColumnKey(columnId, after);
  if (!presentation || !frame || !oldKey || !newKey || oldKey === newKey) return presentation;
  const migrate = <T extends FigureLayout>(layout: T): T => {
    const columns = layout.rankColumns;
    const alias = columns?.find(column => column.key === oldKey)?.alias;
    const aliasUnit = namedTimeUnit(alias), targetUnit = unit(after.unit);
    if (aliasUnit && targetUnit && aliasUnit.canonical !== targetUnit.canonical) {
      throw new TypeError(`列别名「${alias}」保留了另一单位。请先在外框的列设置移除或更正别名末尾单位，再换算；不会改写你的别名。`);
    }
    const order = layout.rankOrder;
    if (!columns?.some(column => column.key === oldKey || column.key === newKey) &&
        !order?.some(key => key === oldKey || key === newKey)) return layout;
    const rankColumns = columns?.filter(column => column.key !== newKey)
      .map(column => column.key === oldKey ? { ...column, key: newKey } : column);
    const rankOrder = order?.filter(key => key !== newKey).map(key => key === oldKey ? newKey : key);
    const next = { ...layout };
    if (rankColumns?.length) next.rankColumns = rankColumns;
    else delete next.rankColumns;
    if (rankOrder?.length) next.rankOrder = rankOrder;
    else delete next.rankOrder;
    return next;
  };
  const current: FigureFrame = migrate(frame);
  let next = current;
  for (const slot of figureLayoutSlots) {
    const item = frame.layouts?.[slot];
    if (!item) continue;
    const converted = migrate(item);
    if (converted === item) continue;
    next = { ...next, layouts: { ...next.layouts, [slot]: converted } };
  }
  if (next === frame) return presentation;
  return { ...presentation, figureStyle: withFigureFrame(presentation.figureStyle, next) };
}
