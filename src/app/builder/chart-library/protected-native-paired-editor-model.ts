import { numericText, parseNumeric } from "../../../shared/ranking-number";
import { assertProtectedPairedUpdate, serializeProtectedPairedDocument, type ProtectedPairedDocument }
  from "../../../shared/charts/protected-paired-document";
import type { PairedInputs } from "../studio/_matrix/studio-paired-panel-model";

export type EditResult = { kind: "unchanged" } | { kind: "ready"; document: string } |
  { kind: "invalid"; message: string; row?: string; column?: string };

export function visiblePairedRows(snapshot: ProtectedPairedDocument) {
  const { rows, measures } = snapshot.document.spec;
  const { sourceColumns: { left, right }, rows: origins } = snapshot.privateOrigin;
  const sides = [
    { id: left, label: "左端", axis: measures[0], index: 0 },
    { id: right, label: "右端", axis: measures[1], index: 1 },
  ] as const;
  const binding = new Map(origins.map(row => [row.targetRowId, row]));
  return { sides, rows: rows.map(row => ({ ...row, original: binding.get(row.targetRowId)! })) };
}

export function prepareNativePairedDraft(snapshot: ProtectedPairedDocument, inputs: PairedInputs): EditResult {
  const { rows, sides } = visiblePairedRows(snapshot);
  const knownRows = new Set(rows.map(row => row.targetRowId)), knownCols = new Set(sides.map(side => side.id));
  for (const [row, cells] of inputs) if (!knownRows.has(row) || [...cells.keys()].some(col => !knownCols.has(col))) {
    return { kind: "invalid", message: "原行或左右端身份已变化，未提交。" };
  }
  const next = structuredClone(snapshot);
  let changed = false;
  for (const [index, row] of rows.entries()) {
    const { targetRowId, original, value } = row;
    for (const side of sides) {
      const text = inputs.get(targetRowId)?.get(side.id);
      if (text === undefined) continue;
      const token = numericText(text);
      const parsed = token === "" ? null : parseNumeric(token, "decimal-point");
      if (token !== "" && (parsed === null || Math.abs(parsed) > 1e15 || (parsed === 0 && token.startsWith("-")))) {
        return { kind: "invalid", row: targetRowId, column: side.id,
          message: `原图库第 ${original.originalIndex + 1} 条的${side.label}须使用有效原数，不能附单位或填写负零；留空是缺测。` };
      }
      if (!Object.is(parsed, value.values[side.index])) changed = true;
      next.document.spec.rows[index].value.values[side.index] = parsed;
    }
  }
  if (!changed) return { kind: "unchanged" };
  assertProtectedPairedUpdate(snapshot, next);
  return { kind: "ready", document: serializeProtectedPairedDocument(next) };
}
