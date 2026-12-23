import { readMatrixExchange, type MatrixExchange } from "./participant-matrix-table";
import { isScoreMeasure, readChartSpec, type ChartMeasure, type MetricRow, type ValueFormat } from "./charts/chart-spec";
import { measureParts, quoteMeasure } from "./ranking-measures";
import { decimalNumberPattern, parseDecimalNumber, numericText, parseNumeric, scoreNumberText } from "./ranking-number";

export type MatrixImportRequest = { rawText: string } & (
  | { measures: readonly ChartMeasure[]; weights: readonly number[] }
  | { measures?: never; weights?: never }
);

export interface ParsedMatrixResult {
  participantExchange?:MatrixExchange;
  measures: ChartMeasure[];
  weights: number[];
  rows: MetricRow[];
  warnings: string[];
  retainedColumns: number;
  /** New, unrecognized scoring columns. The provisional "better" is not a user choice. */
  reviewColumns?: number[];
}

export const importedMatrixInfo = {
  kind: "matrix",
  title: "自定义多指标模型对比表",
  description: "来自本次粘贴的数据。",
  source: "用户导入数据",
  referenceUrl: "#",
} as const;

export function validateMatrixColumnNames(labels: readonly string[], firstColumn: number): void {
  const seen = new Map<string, number>();
  labels.forEach((label, index) => {
    const name = label.trim();
    const column = firstColumn + index;
    if (!name) throw new TypeError(`第 ${column} 列缺少指标名。`);
    const first = seen.get(name);
    if (first !== undefined) throw new TypeError(`第 ${column} 列与第 ${first} 列的指标名「${name}」重复。`);
    seen.set(name, column);
  });
}

export function readWeights(weights: unknown, measures: readonly ChartMeasure[]): number[] {
  if (!Array.isArray(weights) || weights.length !== measures.length ||
      !weights.every((weight) => typeof weight === "number" && Number.isFinite(weight) && weight >= 0 && weight <= 100)) {
    throw new TypeError("草稿权重必须与指标列一一对应，取值为 0–100。");
  }
  return weights;
}

export function readMatrixImportResult(value: unknown): ParsedMatrixResult {
  if (!value || typeof value !== "object" || !("measures" in value) || !("rows" in value) || !("weights" in value) ||
      !("warnings" in value) || !Array.isArray(value.warnings) || !value.warnings.every(item => typeof item === "string") ||
      !("retainedColumns" in value) || typeof value.retainedColumns !== "number" || !Number.isInteger(value.retainedColumns)) {
    throw new TypeError("矩阵导入结果缺少必要字段或字段类型错误。");
  }
  const spec = readChartSpec(JSON.stringify({ ...importedMatrixInfo, measures: value.measures, rows: value.rows }));
  if (spec.kind !== "matrix") throw new TypeError("导入结果不是多指标表。");
  if (value.retainedColumns < 0 || value.retainedColumns > spec.measures.length) throw new RangeError("保留的指标列数超出表格范围。");
  const review = "reviewColumns" in value ? value.reviewColumns : [];
  if (!Array.isArray(review) || new Set(review).size !== review.length ||
      !review.every(i => Number.isSafeInteger(i) && i >= 0 && i < spec.measures.length && isScoreMeasure(spec.measures[i]))) {
    throw new TypeError("待确认的计分列无效。");
  }
  if (spec.rows.some(row=>row.participant) && !("participantExchange" in value)) throw new TypeError("参评矩阵导入响应缺少原行列映射。");
  return {
    ...("participantExchange" in value ? {participantExchange:readMatrixExchange(value.participantExchange,spec.rows,spec.measures.length)} : {}),
    ...(review.length ? { reviewColumns: review } : {}),
    measures: spec.measures, rows: spec.rows, weights: readWeights(value.weights, spec.measures),
    warnings: value.warnings, retainedColumns: value.retainedColumns,
  };
}

export const missingCell = /^(?:-|—|n\/a|na|null|无)?$/i;
export const isoDateCell = /^(?:\d{4}|[+-]\d{6})-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/;

export function parseValue(input: string, format: ValueFormat): number | null {
  const text = numericText(input);
  if (missingCell.test(text)) return null;
  let value: number | null;
  if (format === "date" && isoDateCell.test(text)) {
    value = Date.parse(text);
    if (!Number.isFinite(value)) return null;
    const iso = new Date(value).toISOString();
    if ((text.includes("T") ? iso : iso.split("T")[0]) !== text) return null;
  } else {
    const literal = format === "usd" ? text.replace(/^(?:US\$|\$)\s*/i, "") : format === "date" ? text : scoreNumberText(text);
    value = parseNumeric(literal, "decimal-point");
    if (value === null && decimalNumberPattern.test(literal)) {
      throw new RangeError("超出可表示的数值范围，请核对指数。");
    }
  }
  if (value !== null && Math.abs(value) > 1e15) throw new RangeError("数值的绝对值不能超过 10¹⁵。");
  return value;
}

export function parseMatrixCellEdit(input: string, format: ValueFormat): number | null {
  if (!input.trim()) return null;
  const value = parseValue(input, format);
  if (value === null) {
    throw new TypeError(`请输入有效${format === "date" ? "日期或数值" : format === "usd" ? "美元金额" : "数字（如 74.375 或 74.375%）"}。留空可清除当前值。`);
  }
  return value;
}

export const csvFormats = { number: "数值", usd: "美元", percent: "百分比", date: "日期" } as const;
export const csvRoles = { score: "计分", uncertainty: "区间", "sample-count": "样本数" } as const;

// Only the explicitly versioned participant table carries a registered dimension.
// Only these two common denominators have cross-language aliases here. Unknown
// slash denominators on a known unit are compared literally, never converted.
function exchangeDenominator(raw:string|undefined):string {
  const text=(raw??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
  if (/^(?:tasks?|(?:每)?(?:项|个)?任务)$/.test(text)) return "task";
  if (/^(?:(?:1\s*m|(?:one |1 )?million)\s*(?:tokens?|词元)|百万\s*(?:tokens?|词元))$/i.test(text)) return "1m tokens";
  return text;
}
function captionDenominator(caption:string):string {
  const c=caption.normalize("NFKC").trim().toLowerCase();
  const base=c.replace(/(?:成本|单价|价格|费用|报价|耗时|用时|时长|时间|延迟)\s*$/,"").trim()
    .replace(/(?:的)?(?:平均|参考|预估|实际)?$/,"").trim();
  const chinese=/(?:每(?:个|项)?|单(?:个|项)?)(任务|百万\s*(?:tokens?|词元)|1\s*m\s*(?:tokens?|词元))$/.exec(base);
  const english=/\bper[\s-]+(tasks?|(?:1\s*m|(?:one |1 )?million)\s+tokens?)$/.exec(c);
  return exchangeDenominator(chinese?.[1]??english?.[1]);
}
function exchangeUnit(text:string) {
  const p=measureParts(text),token=p.numerator.toLowerCase();
  const core=quoteMeasure(p.numerator)?.currency??(/^(?:ms|milliseconds?|毫秒)$/.test(token)?"ms":
    /^(?:s|secs?|seconds?|秒)$/.test(token)?"s":/^(?:min|minutes?|分钟)$/.test(token)?"min":
    /^(?:h|hours?|小时)$/.test(token)?"h":/^(?:%|percent|percentage|百分比|百分数)$/.test(token)?"%":undefined);
  return {core,den:exchangeDenominator(p.denominator)};
}
/** A known caption/denominator may veto a conflicting unit; agreement never verifies an assay. */
export function assertRegisteredMeasureUnit(label:string,unit:string|undefined):void {
  const name=measureParts(label), outer=captionDenominator(name.caption??label);
  const inside=exchangeUnit(name.unit||label), registered=unit?exchangeUnit(unit):undefined;
  const innerDen=inside.core||inside.den==="task"||inside.den==="1m tokens"?inside.den:"";
  if ((outer && innerDen && outer!==innerDen) || (registered && (
      (inside.core && inside.core!==registered.core) || (innerDen && innerDen!==registered.den) || (outer && outer!==registered.den)))) {
    throw new TypeError("指标「"+label+"」的明确单位与登记单位或标题分母不符；请核对原值或保留完整 JSON，不做换算。");
  }
}
function exchangeColumnParts(m:ChartMeasure) {
  assertRegisteredMeasureUnit(m.label,m.unit);
  return {
    prefix:m.label+"〔"+csvFormats[m.format]+"·"+(m.better==="higher"?"越高越好":"越低越好")+"·"+csvRoles[m.role??"score"]+"·权重 ",
    suffix:"〕"+(m.unit===undefined?"〔单位未登记〕":"〔登记单位 "+JSON.stringify(m.unit)+"〕"),
  };
}
export function participantMatrixHeader(m:ChartMeasure,weight:number):string {
  const {prefix,suffix}=exchangeColumnParts(m);
  return prefix+String(weight)+suffix;
}
export function participantMatrixWeight(header:string,m:ChartMeasure,location:string):number {
  const {prefix,suffix}=exchangeColumnParts(m);
  if(!header.startsWith(prefix)||!header.endsWith(suffix))throw new TypeError(location+" 的指标、方向、格式、角色或登记单位与明示表头不符。");
  const n=parseDecimalNumber(numericText(header.slice(prefix.length,-suffix.length)));
  if(n===null||n<0||n>100)throw new RangeError(location+" 的列权重须为 0 到 100。");
  return n;
}
/** Typed cells contain raw quantities, never currency/percent decorations or inferred conversions. */
export function participantMatrixValue(raw:string,format:ValueFormat,location:string):number|null {
  const text=numericText(raw);
  if(missingCell.test(text))return null;
  const n=format==="date"&&isoDateCell.test(text)?parseValue(text,"date"):parseDecimalNumber(text);
  if(n===null||Math.abs(n)>1e15)throw new TypeError(location+" 不是有效原始数值或日期：数值不加货币、百分号或分组，按表头登记单位填写；整表未导入。");
  return n;
}

export function defaultMeasureWeights(measures: readonly ChartMeasure[]): number[] {
  return measures.map(measure => isScoreMeasure(measure) ? 50 : 0);
}
