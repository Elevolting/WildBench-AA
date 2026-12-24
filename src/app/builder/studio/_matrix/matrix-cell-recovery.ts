import { fingerprint } from "../../../../shared/draft-integrity";
import { sameDocumentValue } from "../../../../shared/document-json";
import { editMatrixCell, measurementAt, replaceMatrixCell } from "../../../../shared/matrix-value-edit";
import { prepareMatrixWrite, type MatrixDraft } from "../../matrix-store";
import { validId } from "../../../../shared/work-library";
import type { MatrixOperation } from "../../joined-item";

type Value = number | null;
type Position = { row: string; column: string };
type Entry = Position & {
  operation: MatrixOperation; axes: string;
  original: Value; target: Value; attempted?: Value; originalHandEdited?: boolean;
};
export interface CellRecord { entry: Entry; raw?: string }
export interface CellEdit extends CellRecord {
  base: MatrixDraft; draft: MatrixDraft; attempted?: MatrixDraft; issue?: string;
}

type Source = { library: string; id: string; version: number };
const invalid = "待核对记录损坏或与当前工作库不符，已保留，未写入。";
const moved = "暂存与原表的行列、参评身份、指标方向或出处无法匹配。请下载数值核对，工作库未改动。";
const offline = "浏览器无法保留这笔暂存。请在关闭前先下载待保存稿。";
const key = (source: Pick<Source, "library" | "id">) => "wildbench.matrix-cell.v1." + source.library + "." + source.id + ".";
const name = (op: MatrixOperation) => key(op) + op.operationId;
const limit = 4096;
const numeric = (v: unknown): v is Value => v === null || typeof v === "number" && Number.isFinite(v);

// Corruption and identity checks, not authentication. Store no names, artwork or full table.

function position(draft: MatrixDraft, cell: Position) {
  const r = draft.rowIds?.indexOf(cell.row) ?? -1;
  const c = draft.columnIds?.indexOf(cell.column) ?? -1;
  if (c < 0 || r < 0) throw new Error(moved);
  return { r, c };
}

function context(draft: MatrixDraft, cell: Position) {
  const { r, c } = position(draft, cell);
  const row = draft.spec.rows[r];
  const citation = measurementAt(draft, r, c);
  const measures = draft.spec.measures.map(m => Object.entries(m).filter(([, v]) => v !== undefined).sort());
  return fingerprint(JSON.stringify([draft.presetId, draft.spec.kind, draft.rowIds, draft.columnIds, measures,
    row && [row.name, row.provider, row.group], ...(row?.participant ? [row.participant] : []),
    ...(citation ? [citation.dataset, citation.datasetVersion, citation.sourceUrl] : [])]));
}

function difference(base: MatrixDraft, draft: MatrixDraft) {
  if (!base.columnIds || !base.rowIds || !sameDocumentValue(base.columnIds, draft.columnIds) ||
      !sameDocumentValue(base.rowIds, draft.rowIds)) return;
  for (let r = 0; r < base.spec.rows.length; r++) {
    const a = base.spec.rows[r].values;
    const b = draft.spec.rows[r]?.values;
    if (!b || b.length !== a.length) return;
    if (a === b) continue;
    const i = a.findIndex((value, j) => value !== b[j]);
    if (i < 0) continue;
    const cell = { row: base.rowIds[r], column: base.columnIds[i] };
    if (!sameDocumentValue(editMatrixCell(base, r, i, b[i]), draft)) return;
    const citation = measurementAt(base, r, i);
    return { ...cell, original: a[i], target: b[i], ...(citation && { originalHandEdited: citation.handEdited }) };
  }
}

export function verifyCell(edit: CellRecord) {
  if (edit.raw && localStorage.getItem(name(edit.entry.operation)) !== edit.raw) {
    throw new Error("暂存已在其他页面变更，请重新读取原表。");
  }
}

export function removeCellRecord(edit: CellRecord) {
  if (!edit.raw) return;
  verifyCell(edit);
  localStorage.removeItem(name(edit.entry.operation));
}

export function forgetCell(edit: CellEdit) {
  try { removeCellRecord(edit); }
  catch { /* A replacement record or a storage error cannot invalidate a confirmed work revision. */ }
}

export function stageCell(source: Source, displayed: MatrixDraft, draft: MatrixDraft, prior?: CellEdit): CellEdit | undefined {
  if (source.version < 1) return;
  const changed = difference(displayed, draft);
  if (prior) {
    verifyCell(prior);
    if (!changed || changed.row !== prior.entry.row || changed.column !== prior.entry.column ||
        prior.entry.operation.library !== source.library || prior.entry.operation.id !== source.id) {
      throw new Error("这笔原表暂存只支持继续编辑同一格。请先核对原表；其他改动需单独下载，保存副本会新建作品。");
    }
  }
  if (!changed) return;
  const { library, id, version } = source;
  const operation: MatrixOperation = { library, id, baseVersion: version, operationId: crypto.randomUUID() };
  const base = prior?.base ?? displayed;
  const entry: Entry = { ...changed, axes: context(base, changed), operation };
  if (prior) {
    // The original operation may have committed even when the editor saw no receipt.
    const earlier = prior.entry.operation.previous ?? prior.entry.operation;
    operation.previous = { operationId: earlier.operationId, baseVersion: earlier.baseVersion };
    entry.original = prior.entry.original;
    entry.originalHandEdited = prior.entry.originalHandEdited;
    entry.attempted = prior.entry.attempted === undefined ? prior.entry.target : prior.entry.attempted;
  }
  const edit = { entry, base, draft, attempted: prior?.attempted ?? prior?.draft };
  const text = JSON.stringify(entry);
  const raw = JSON.stringify([fingerprint(text), text]);
  try {
    if (raw.length > limit || localStorage.getItem(name(operation)) !== null) throw new Error(offline);
    localStorage.setItem(name(operation), raw);
    if (localStorage.getItem(name(operation)) !== raw) throw new Error(offline);
    if (prior) forgetCell(prior);
    return { ...edit, raw };
  } catch { return { ...edit, issue: offline }; }
}

function decode(source: Source, raw: string, storedKey: string): Entry {
  if (raw.length > limit) throw new Error(invalid);
  const pair = JSON.parse(raw);
  if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[1] !== "string" || pair[0] !== fingerprint(pair[1])) throw new Error(invalid);
  const entry = JSON.parse(pair[1]) as Entry;
  const op = entry.operation;
  const valid = (ref: { operationId: string; baseVersion: number }) => validId(ref.operationId) &&
    Number.isSafeInteger(ref.baseVersion) && ref.baseVersion > 0 && ref.baseVersion <= source.version;
  if (op.library !== source.library || op.id !== source.id || name(op) !== storedKey || !valid(op) ||
      !validId(entry.column) || !validId(entry.row) ||
      !numeric(entry.original) || !numeric(entry.target) || typeof entry.axes !== "string" ||
      (entry.originalHandEdited !== undefined && typeof entry.originalHandEdited !== "boolean") ||
      (op.previous ? !valid(op.previous) || op.previous.baseVersion > op.baseVersion ||
        op.previous.operationId === op.operationId || !numeric(entry.attempted) : entry.attempted !== undefined)) throw new Error(invalid);
  return entry;
}

export function cellRecoveries(source: Source, current: MatrixDraft) {
  const files: CellEdit[] = [];
  let issue = "";
  const unmatched: (CellRecord & { text: string })[] = [];
  if (source.version > 0) try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(key(source))) continue;
      try {
        const raw = localStorage.getItem(k);
        if (!raw) throw new Error(invalid);
        const entry = decode(source, raw, k);
        const r = current.rowIds?.indexOf(entry.row) ?? -1, c = current.columnIds?.indexOf(entry.column) ?? -1;
        if (r < 0 || c < 0 || entry.axes !== context(current, entry) ||
            !!measurementAt(current, r, c) !== (entry.originalHandEdited !== undefined)) {
          issue = moved;
          const text = JSON.stringify({ id: source.id, version: entry.operation.baseVersion, row: entry.row,
            column: entry.column, original: entry.original, attempted: entry.attempted, target: entry.target });
          unmatched.push({ entry, raw, text });
          continue;
        }
        const base = replaceMatrixCell(current, r, c, { value: entry.original, handEdited: entry.originalHandEdited ?? false });
        const draft = replaceMatrixCell(current, r, c, { value: entry.target, handEdited: true });
        const attempted = entry.attempted === undefined ? undefined :
          replaceMatrixCell(current, r, c, { value: entry.attempted, handEdited: true });
        prepareMatrixWrite(base);
        prepareMatrixWrite(draft);
        if (attempted) prepareMatrixWrite(attempted);
        files.push({ raw, entry, base, draft, attempted });
      } catch (error) { issue = error instanceof Error && error.message === moved ? moved : invalid; }
    }
  } catch { issue = offline; }
  return { files, issue, unmatched };
}
