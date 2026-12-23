import { nativeAxisCaption } from "../figure-frame";
import {formatExactValue,type ChartMeasure,type ValueFormat} from "./chart-spec";

/** Display only. Preserve the exact source timestamp and the author’s axis
 * registration. Sub-millisecond numeric timestamps must not pass through Date,
 * which would silently discard their fraction. */
export function bandXDisplay(value:number,format:ValueFormat) {
  if(format!=="date"||!Number.isInteger(value))return {kind:"scalar" as const,text:formatExactValue(value,format)};
  const iso=new Date(value).toISOString(), at=iso.indexOf("T"), day=iso.slice(0,at);
  const clock=iso.slice(at)==="T00:00:00.000Z"?"":iso.slice(at);
  return {kind:"utc" as const,text:day+clock,iso,day,clock};
}
export function bandXAxisLabel(m:Pick<ChartMeasure,"label"|"unit"|"format">) {
  const name=nativeAxisCaption(m);
  return name+(m.format==="date"&&m.unit?.trim().toUpperCase()!=="UTC"?" · 显示 UTC":"");
}
