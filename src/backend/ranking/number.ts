import { secondaryMeasure } from "../../shared/ranking";
import type { PasteNumberFormat } from "./types";

export function scoreNumberText(raw: string): string {
  return /^([+-]?[\d.,]+(?:e[+-]?\d+)?)\s*[%％]$/i.exec(raw.trim())?.[1] ?? raw;
}

const decimalNumberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function parseNumeric(raw: string, format: PasteNumberFormat): number | null {
  const text = raw.trim();
  const local = format === "decimal-point" ? text : text.replace(/[.,]/g, (separator) => separator === "," ? "." : ",");
  const grouped = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;
  if (!decimalNumberPattern.test(local) && !grouped.test(local)) return null;
  const normalized = local.replace(/,/g, "");
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export function axisCurrency(label: string): string | null {
  const normalized = label.trim().normalize("NFKC");
  if (!normalized) return null;
  const currency = secondaryMeasure(normalized);
  if (currency.kind === "currency") return currency.unit;
  const rateUnit = /\(([^()/]+)\/[^()]+\)$/.exec(normalized)?.[1].trim();
  if (!rateUnit) return null;
  const rateCurrency = secondaryMeasure(rateUnit);
  return rateCurrency.kind === "currency" ? rateCurrency.unit : null;
}

export function currencyNumberText(raw: string, expectedCurrency: string | null, location: string, model: string): string {
  if (!/\p{Sc}/u.test(raw)) return raw;
  const prefix = /^(?:US\$|\p{Sc})/iu.exec(raw.trim())?.[0] ?? "";
  const symbol = prefix?.normalize("NFKC").toUpperCase();
  const currency = symbol === "$" || symbol === "US$" ? "USD" : symbol === "€" ? "EUR" : symbol === "£" ? "GBP" : null;
  const context = `${location}的「${raw}」${model}`;
  if (expectedCurrency === null) throw new Error(`${context}所在字段未声明货币单位，请核对后删除货币符号。`);
  if (currency === null) throw new Error(`${context}中的货币符号不明确。该字段使用 ${expectedCurrency}，请核对币种后填写数值。`);
  if (currency !== expectedCurrency) {
    throw new Error(`${context}的货币符号表示 ${currency}，与字段单位 ${expectedCurrency} 不符。请按源数据修正符号或表头。`);
  }
  const numberText = raw.trim().slice(prefix.length).trim();
  if (!numberText || /\p{Sc}/u.test(numberText)) throw new Error(`${context}需要完整的金额数字。`);
  return numberText;
}

export function parsePasteNumber(raw: string, text: string, format: PasteNumberFormat, location: string, model: string): number | null {
  if (/[%％]/.test(text)) return null;
  const value = parseNumeric(text, format);
  const alternate = format === "decimal-point" ? "decimal-comma" : "decimal-point";
  if (value === null && parseNumeric(text, alternate) !== null) {
    const formatLabel = alternate === "decimal-comma" ? "小数逗号" : "小数点";
    throw new Error(`${location}的「${raw}」${model}与所选数字格式不符，请选择「${formatLabel}」或改写该数值。`);
  }
  if (value === null && /\d[,.]|[,.]\d/.test(text)) {
    throw new Error(`${location}的「${raw}」${model}格式无效，请检查小数符号和千位分隔。`);
  }
  return value;
}

export function readNativePasteNumber(raw: string, text: string, location: string, model: string): number {
  const value = Number(text);
  if (!decimalNumberPattern.test(text.trim()) || !Number.isFinite(value)) {
    throw new SyntaxError(`${location}的「${raw}」${model}不符合原生导出数字格式，请使用小数点并移除千位分隔。`);
  }
  return value;
}
