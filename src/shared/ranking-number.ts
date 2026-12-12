import { quoteMeasure } from "./ranking-measures";
import type { PasteNumberFormat } from "./ranking-import";

export function scoreNumberText(raw: string): string {
  const text = numericText(raw);
  return /^([+-]?[\d.,]+(?:e[+-]?\d+)?)\s*%$/i.exec(text)?.[1] ?? text;
}

export const decimalNumberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const groupedNumberPattern = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;

/** Normalize full-width spreadsheet punctuation without converting superscripts into extra digits. */
export function numericText(raw: string): string {
  return raw.trim().replace(/[０-９＋－．，％Ｅｅ＄￡￥]/gu, char => char.normalize("NFKC")).replace(/−/g, "-");
}

/** A nonzero mantissa that rounds all the way to zero is not a measured zero. */
export function parseDecimalNumber(text: string): number | null {
  if (!decimalNumberPattern.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  if (value === 0) return /[1-9]/.test(text.split(/e/i)[0]) ? null : 0;
  return value;
}

export function parseNumeric(raw: string, format: PasteNumberFormat): number | null {
  const text = numericText(raw);
  const local = format === "decimal-point" ? text : text.replace(/[.,]/g, (separator) => separator === "," ? "." : ",");
  return parseDecimalNumber(groupedNumberPattern.test(local) ? local.replace(/,/g, "") : local);
}

export function axisCurrency(label: string): string | null {
  return quoteMeasure(label)?.currency ?? null;
}

export function currencyNumberText(raw: string, expectedCurrency: string | null, location: string, model: string): string {
  if (!/\p{Sc}/u.test(raw)) return raw;
  const prefix = /^(?:US[$＄]|\p{Sc})/iu.exec(raw.trim())?.[0] ?? "";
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
