import { decimalNumberPattern, numericText, parseDecimalNumber, parseNumeric } from "../../shared/ranking-number";
import type { PasteNumberFormat } from "./types";

export { axisCurrency, currencyNumberText, parseNumeric, scoreNumberText } from "../../shared/ranking-number";

export function parsePasteNumber(raw: string, text: string, format: PasteNumberFormat, location: string, model: string): number | null {
  if (/[%％]/.test(text)) return null;
  const value = parseNumeric(text, format);
  const alternate = format === "decimal-point" ? "decimal-comma" : "decimal-point";
  if (value === null && parseNumeric(text, alternate) !== null) {
    const formatLabel = alternate === "decimal-comma" ? "小数逗号" : "小数点";
    throw new Error(`${location}的「${raw}」${model}与所选数字格式不符，请选择「${formatLabel}」或改写该数值。`);
  }
  const normalized = numericText(text);
  if (value === null && decimalNumberPattern.test(format === "decimal-comma" ? normalized.replace(",", ".") : normalized)) {
    throw new RangeError(`${location}的「${raw}」${model}超出可表示的数值范围，请核对指数。`);
  }
  if (value === null && /\d[,.]|[,.]\d/.test(normalized)) {
    throw new Error(`${location}的「${raw}」${model}格式无效，请检查小数符号和千位分隔。`);
  }
  return value;
}

export function readNativePasteNumber(raw: string, text: string, location: string, model: string): number {
  const normalized = numericText(text);
  const value = parseDecimalNumber(normalized);
  if (value === null) {
    if (decimalNumberPattern.test(normalized)) {
      throw new RangeError(`${location}的「${raw}」${model}超出可表示的数值范围，请核对指数。`);
    }
    throw new SyntaxError(`${location}的「${raw}」${model}不符合原生导出数字格式，请使用小数点并移除千位分隔。`);
  }
  return value;
}
