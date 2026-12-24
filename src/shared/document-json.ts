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

/** Inspect the original text after successful JSON parsing. Count decoded names within each object. */
export function assertUniqueJsonFields(text: string, message: string): void {
  const scopes: Set<string>[] = [];
  // Scan string boundaries without a backtracking frame for every byte of a large image.
  const token = /[{}"]/g, boundary = /["\\]/g, colon = /\s*:/y;
  while (token.test(text)) {
    const start = token.lastIndex - 1;
    if (text[start] === "{") {
      scopes.push(new Set());
      continue;
    }
    if (text[start] === "}") {
      scopes.pop();
      continue;
    }
    boundary.lastIndex = start + 1;
    while (boundary.test(text)) {
      if (text[boundary.lastIndex - 1] === '"') break;
      boundary.lastIndex++;
    }
    if (!boundary.lastIndex) throw new SyntaxError("作品中的字符串缺少结束引号。");
    token.lastIndex = colon.lastIndex = boundary.lastIndex;
    if (!colon.test(text)) continue;
    const raw = text.slice(start, boundary.lastIndex);
    const key: string = raw.includes("\\") ? JSON.parse(raw) : raw.slice(1, -1);
    const fields = scopes.at(-1);
    if (!fields || fields.has(key)) throw new TypeError(message);
    fields.add(key);
  }
}

export function readUniqueDocumentJson(text: string, duplicateMessage: string) {
  const input = readDocumentJson(text);
  assertUniqueJsonFields(text, duplicateMessage);
  return input;
}

/** Keep authored numeric values intact before serialization, including in nested source material. */
export function exactNumberJsonWriter(message: string) {
  return (input: object | JsonValue, indent?: number): string => JSON.stringify(input, (_, value: JsonValue) => {
    if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) throw new TypeError(message);
    return value;
  }, indent);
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
