import { numericText, parseNumeric, scoreNumberText } from "../../../shared/ranking-number";
import {
  assertProtectedIntervalUpdate, readProtectedIntervalDocument, serializeProtectedIntervalDocument,
  type ProtectedIntervalDocument,
} from "../../../shared/charts/protected-interval-document";

export const intervalValueFields = [
  { key: "low", label: "下界" }, { key: "value", label: "主值" }, { key: "high", label: "上界" },
] as const;

export type IntervalValueKey = typeof intervalValueFields[number]["key"];
type TextByField = Partial<Record<IntervalValueKey, string>>;
export type ProtectedIntervalInputs = ReadonlyMap<string, TextByField>;

export type ProtectedIntervalEdit =
  | { kind: "invalid"; message: string; rowId?: string; field?: IntervalValueKey }
  | { kind: "unchanged" }
  | { kind: "ready"; next: ProtectedIntervalDocument };

function parseValue(text: string, percent: boolean): number | null {
  const input = percent ? scoreNumberText(text) : numericText(text);
  const value = parseNumeric(input, "decimal-point");
  // The common input parser intentionally collapses signed zero. This private codec must not.
  return value === null || Math.abs(value) > 1e15 || (value === 0 && input.startsWith("-")) ? null : value;
}

/** Build from the original private document, not the renderer's public projection.
 * Only the three chart numbers are writable. Unchanged IDs and author text never round-trip through inputs.
 */
export function prepareProtectedIntervalEdit(initial: ProtectedIntervalDocument, edits: ProtectedIntervalInputs): ProtectedIntervalEdit {
  const spec = initial.document.spec;
  const rows = [...spec.rows];
  const pending = new Map(edits);
  let changed = false;
  for (const [index, row] of rows.entries()) {
    const input = pending.get(row.targetRowId);
    if (!input) continue;
    pending.delete(row.targetRowId);
    const value = { ...row.value };
    const prefix = `第 ${index + 1} 行`;
    for (const { key, label } of intervalValueFields) {
      const text = input[key];
      if (text === undefined) continue;
      const parsed = parseValue(text, spec.measure.format === "percent");
      if (parsed === null) {
        return {
          kind: "invalid", rowId: row.targetRowId, field: key,
          message: `${prefix}的${label}须为绝对值不超过 10¹⁵ 的有效数字，不能留空或填负零。`,
        };
      }
      value[key] = parsed;
    }
    if (value.low > value.value || value.value > value.high) {
      return { kind: "invalid", rowId: row.targetRowId, message: `${prefix}须满足下界 ≤ 主值 ≤ 上界。` };
    }
    if (spec.measure.scale === "log" && value.low < 1e-15) {
      return { kind: "invalid", rowId: row.targetRowId, field: "low", message: `${prefix}的对数轴下界须至少为 10⁻¹⁵。` };
    }
    if (intervalValueFields.some(({ key }) => !Object.is(value[key], row.value[key]))) {
      changed = true;
      rows[index] = { ...row, value };
    }
  }
  if (pending.size) return { kind: "invalid", message: "图表的原行标识已变化，请取消并重新打开，未保存。" };
  if (!changed) return { kind: "unchanged" };

  const next = readProtectedIntervalDocument(serializeProtectedIntervalDocument({
    ...initial,
    document: { ...initial.document, spec: { ...spec, rows } },
  }));
  assertProtectedIntervalUpdate(initial, next);
  return { kind: "ready", next };
}
