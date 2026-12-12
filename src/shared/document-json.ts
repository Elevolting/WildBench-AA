export type JsonValue = string | number | boolean | null | JsonObject | JsonValue[];
export interface JsonObject {
  [key: string]: JsonValue | undefined;
}

// The JSON reviver receives the number token before IEEE-754 rounding on supported runtimes.
function checkMagnitude(key: string, value: JsonValue, context?: { source?: string }): JsonValue {
  if (typeof value !== "number") return value;
  if (value !== 0 && Number.isFinite(value)) return value;
  const field = /^\d+$/.test(key) ? `数组第 ${Number(key) + 1} 项` : `字段「${key}」`;
  if (!Number.isFinite(value)) throw new RangeError(`作品中${field}的数值超出范围，请缩小量级。`);
  const source = context?.source;
  if (!source) throw new RangeError("当前浏览器无法核对作品中的极小数值，请使用新版浏览器打开。");
  if (/[1-9]/.test(source.split(/e/i)[0])) {
    throw new RangeError(`作品中${field}的数值 ${source.slice(0, 48)} 过小，读入会变成 0。请调整单位后再导入。`);
  }
  return value;
}

export function readDocumentJson(text: string): JsonValue {
  const json = text.replace(/^\uFEFF/, "");
  // Skip the full reviver walk for documents with ordinary decimal numbers.
  if (!/\d[eE][+-]?\d{3}|\d{200}/.test(json)) return JSON.parse(json);
  return JSON.parse(json, checkMagnitude);
}

/** Reloading a saved document can reorder JSON keys and omit undefined fields. */
export function sameDocumentValue<T>(left: T, right: T): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left) && Array.isArray(right) && left.length !== right.length) return false;
  const keys = Object.keys({ ...left, ...right }) as (keyof T)[];
  return keys.every(key => sameDocumentValue(left[key], right[key]));
}
