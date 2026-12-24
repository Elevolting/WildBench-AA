import { nativeAxisCaption } from "../figure-frame";
import { formatExactValue, type ChartMeasure, type ValueFormat } from "./chart-spec";

type Axis = Pick<ChartMeasure,"format"|"unit">;

/** Presentation only, for the four native observation kinds. Never infer a dimension
 * from a column name or convert its values. A registered denominator is not a
 * second currency. Compare known numerator spellings without changing the author's text. */
export function nativeDisplayFormat({format,unit}:Axis):ValueFormat {
  if ((format!=="usd" && format!=="percent") || !unit?.trim()) return format;
  const [numerator,...denominator]=unit.normalize("NFKC").trim().toLowerCase().split("/").map(s=>s.trim());
  if (denominator.some(s=>!s)) return "number";
  const matches=format==="usd" ? ["usd","us$","美元"].includes(numerator)
    : ["%","percent","percentage","百分比","百分数"].includes(numerator);
  return matches ? format : "number";
}

export const nativeUtcInputNotice = "日期数值按 UTC 毫秒时间戳解释；更改登记单位不自动换算原数。";
export function nativeFormatNotice(axis:Axis):string {
  if(axis.format==="date") {
    const unit=axis.unit?.normalize("NFKC").trim().toLowerCase();
    return unit && !["utc","ms","millisecond","milliseconds","毫秒"].includes(unit)
      ? "日期值按 UTC 毫秒时间戳显示；登记单位未核实，不换算。" : "";
  }
  if (nativeDisplayFormat(axis)===axis.format) return "";
  return "未核实登记单位可用"+(axis.format==="usd"?"美元":"百分比")+"格式；显示原数，不换算。";
}

export function nativeAxisSummary(axis:Pick<ChartMeasure,"label"|"unit"|"format">, caption=nativeAxisCaption(axis)):string {
  const note=nativeFormatNotice(axis);
  return note ? caption+" · "+note : caption;
}

export function nativeExactValue(value:number|null,axis:Axis):string {
  return value===null ? "缺测" : formatExactValue(value,nativeDisplayFormat(axis));
}

/** For a stand-alone numeric amount without a nearby column heading: print the
 * full registered unit exactly once instead of e.g. “2% %” or a denominatorless $. */
export function nativeQuantity(value:number,axis:Axis):string {
  return axis.unit?.trim() && axis.format!=="date" ? formatExactValue(value,"number")+" "+axis.unit : nativeExactValue(value,axis);
}
