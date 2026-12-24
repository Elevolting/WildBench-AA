import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { compareWorkRevisions } from "../../shared/work-comparison";
import { preserveMeasurement } from "../../shared/score-measurement";
import { binding } from "../work-library/evaluation-changes";
import { defaultTaskCostLabel } from "../../shared/ranking-measures";
import { sameBenchmarkParticipant } from "../../shared/benchmark-participant";
import { serializeMatrixFile } from "../../shared/matrix-document";
import { matrixTableColumns } from "../../shared/matrix-paper-columns";
import { normalizeDocument } from "../../shared/work-items";
import { readChartWorkDocument } from "../../shared/charts/chart-work-document";
import { pin, version, workId, type Pin, type Session } from "./access";
import { fail } from "./diagnostics";
import { editSubject, matrixBody, rankingBody, rowId, safeLabel } from "./boards";
import type { Snapshot } from "../work-library/store";

export const editInput = z.strictObject({ ...pin, rowId, columnId: workId, value: z.number().nullable() });
export const restoreInput = z.strictObject({ ...pin, restoreVersion: version });
export const editReceipt = z.string().regex(/^mcp-edit-[a-f0-9-]{36}$/);
export const undoInput = z.strictObject({ ...pin, editOperationId: editReceipt });

type FieldInput = z.infer<typeof editInput>;
type Cell = Pick<FieldInput, "rowId" | "columnId">;

export function editableHead(session: Session, args: Pin) {
  if (!session.edit.has(args.id)) fail("NOT_AUTHORIZED", "请在启动时明确授权要编辑的作品。");
  const work = session.work(args.id);
  if (work.version !== args.version) fail("VERSION_CONFLICT", "现已保存至 v" + work.version + "，请读取新稿并重新预览。");
  return work;
}

function locateRanking(saved: Snapshot, cell: Cell) {
  const body = rankingBody(saved);
  const row = body.dataset.models.find(r => r.rowId === cell.rowId);
  if (!row || row.hidden) fail("ROW_NOT_FOUND", "指定的单榜行不存在或已隐藏。");
  const col = cell.columnId;
  if (col !== "score" && col !== "cost") fail("NO_COLUMN", "单榜仅允许编辑 score 或 cost。");
  const label = col === "score" ? body.dataset.metric : body.dataset.costLabel ?? defaultTaskCostLabel;
  return { body, row, label, col, oldValue: row[col] } as const;
}

function locateMatrix(saved: Snapshot, library: string, cell: Cell) {
  const draft = matrixBody(saved, library);
  if (draft.gainOrigin || draft.fixedSideOrigin || draft.spec.kind !== "matrix") {
    fail("PROTECTED", "请在普通原值矩阵中选择参评单元格，派生作品须在原编辑器修改。");
  }
  const i = draft.rowIds.indexOf(cell.rowId), j = draft.columnIds.indexOf(cell.columnId);
  const row = draft.spec.rows[i], measure = draft.spec.measures[j];
  if (!row || row.hidden || !measure) fail("CELL_NOT_FOUND", "矩阵行或列不存在，或已隐藏。");
  const layout = matrixTableColumns(draft.spec.measures, draft.columnIds, draft.presentation?.figureStyle?.frame);
  if (layout.options[j]?.hidden) fail("CELL_NOT_FOUND", "指定的指标列已隐藏，请先在工作台显示。");
  if (draft.appearance.participation[j]?.includes(i) === false) fail("NOT_ENTERED", "该行未参评，未改动原值。");
  if (measure.role && measure.role !== "score") fail("NOT_SCORE", "仅允许编辑原始指标值。");
  const citation = draft.publicMeasurements?.find(c => c.rowId === cell.rowId && c.columnId === cell.columnId);
  return { draft, i, j, row, measure, citation, oldValue: row.values[j] };
}

function unchanged(oldValue: number | null, value: number | null) {
  if (oldValue === value) fail("UNCHANGED", "新值和当前值相同，无需新增修订。");
}

function editRanking(saved: Snapshot, args: FieldInput) {
  const { body, row, label, oldValue } = locateRanking(saved, args);
  const { columnId, value } = args;
  unchanged(oldValue, value);
  if (value === null ? columnId === "score" : Math.abs(value) > 1e9 || columnId === "cost" && value !== 0 && value < 1e-6) {
    fail("VALUE", "分数须为正负十亿以内的数值。副轴可以为空、零或 0.000001 到十亿。");
  }
  const edited = preserveMeasurement(row, { ...row, [columnId]: value }, body.dataset);
  const models = body.dataset.models.map(r => r.rowId === row.rowId ? edited : r);
  const next = { ...body, updatedAt: new Date().toISOString(), dataset: { ...body.dataset, models } };
  rankingBody({ ...saved, body: next });
  return { body: next, effect: { ...editSubject(row), label: safeLabel(label), oldValue } };
}

function editMatrix(saved: Snapshot, args: FieldInput, restoreCitation: boolean | undefined) {
  const { draft, i, j, row, measure, oldValue } = locateMatrix(saved, args.library, args);
  unchanged(oldValue, args.value);
  if (args.value !== null && Math.abs(args.value) > 1e15) fail("VALUE", "矩阵数值的绝对值不能超过 10¹⁵。");
  const values = row.values.map((v, col) => col === j ? args.value : v);
  const rows = draft.spec.rows.map((r, index) => index === i ? { ...r, values } : r);
  const publicMeasurements = draft.publicMeasurements?.map(c => c.rowId === args.rowId && c.columnId === args.columnId
    ? { ...c, handEdited: restoreCitation ?? true } : c);
  const next = { ...draft, spec: { ...draft.spec, rows }, ...(publicMeasurements && { publicMeasurements }) };
  const document = normalizeDocument("matrix", serializeMatrixFile(next));
  return { body: { ...saved.body, document }, effect: { ...editSubject(row), label: safeLabel(measure.label), oldValue } };
}

export function fieldChange(session: Session, args: FieldInput) {
  editableHead(session, args);
  return changeAt(session.revision(args), args, undefined);
}

function changeAt(saved: Snapshot, args: FieldInput, restoreCitation: boolean | undefined) {
  const change = saved.body.kind === "matrix" ? editMatrix(saved, args, restoreCitation) : editRanking(saved, args);
  const { rowId, columnId, value } = args;
  const { name, provider, configuration } = change.effect;
  const label = [name, provider, configuration].filter(Boolean).join(" · ");
  const show = (n: number | null) => n === null ? "缺测" : String(n);
  return { effect: { ...change.effect, rowId, columnId, newValue: value, affectedFields: 1 },
    summary: "行 " + JSON.stringify(rowId) + " " + JSON.stringify(label) + "，列 " + columnId +
      " " + JSON.stringify(change.effect.label) + "，" + show(change.effect.oldValue) + " → " + show(value),
    body: change.body };
}

function changedCell(session: Session, args: Pin, kind: "ranking" | "matrix", accepted: number) {
  const { id, library, version: head } = args;
  if (accepted <= 1) fail("NOT_EDIT", "请选择一次已确认的字段编辑。");
  const pair = session.store.revisionPair(id, kind, head, accepted - 1, accepted);
  if (!pair) fail("NO_PAIR", "缺少此次编辑前后的修订。");
  const diff = compareWorkRevisions({ id, library, head, kind }, pair);
  const cells = diff.rows.flatMap(r => diff.columns.flatMap(c => {
    if (!r.from || !r.to || !c.from || !c.to) return [];
    const value = r.from.values[c.from.position - 1];
    return value === r.to.values[c.to.position - 1] ? [] : [{ rowId: r.id, columnId: c.id, value }];
  }));
  if (cells.length !== 1) fail("NOT_SINGLE", "此回执没有唯一可撤销的字段。");
  return { cell: cells[0], pair };
}

export function undoChange(session: Session, args: z.infer<typeof undoInput>) {
  const { kind } = editableHead(session, args);
  const { id, library, editOperationId } = args;
  if (kind !== "ranking" && kind !== "matrix") fail("NO_BOARD", "请选择单榜或矩阵字段编辑。");
  const accepted = session.store.workReceipt(id, editOperationId, kind)?.acceptedVersion ??
    fail("NOT_EDIT", "此作品没有对应的编辑回执。");
  const { cell, pair } = changedCell(session, args, kind, accepted);
  const conflict = () => fail("FIELD_CONFLICT", "这个字段、口径或参评身份后来已改变，请核对后重新编辑。");
  // Share the ledger's exact measurement binding, including intervening source changes.
  const matches = kind === "ranking" ? rankingGuard(pair.to, cell) : matrixGuard(pair.to, library, cell);
  let head: Snapshot = pair.to;
  for (let version = accepted + 1; version <= args.version; version++) {
    head = session.store.revision(id, version) ?? conflict();
    if (!matches(head)) conflict();
  }
  const restoreCitation = kind === "matrix" ? locateMatrix(pair.from, library, cell).citation?.handEdited : undefined;
  const change = changeAt(head, { ...args, ...cell }, restoreCitation);
  return { ...change, effect: { ...change.effect, editOperationId, acceptedVersion: accepted } };
}

function rankingGuard(after: Snapshot, cell: Cell) {
  const fingerprint = (saved: Snapshot) => {
    const { body, row, col } = locateRanking(saved, cell);
    return binding({ id: saved.id, version: saved.version, body }, row, col, true);
  };
  const previous = fingerprint(after);
  return (saved: Snapshot) => isDeepStrictEqual(previous, fingerprint(saved));
}

function matrixGuard(after: Snapshot, library: string, cell: Cell) {
  const before = locateMatrix(after, library, cell);
  return (saved: Snapshot) => {
    const now = locateMatrix(saved, library, cell);
    return sameBenchmarkParticipant(before.row.participant, now.row.participant) &&
      before.row.name === now.row.name && before.row.provider === now.row.provider &&
      isDeepStrictEqual(before.measure, now.measure) && before.oldValue === now.oldValue &&
      isDeepStrictEqual(before.citation, now.citation);
  };
}

function title(saved: Snapshot, library: string) {
  if (saved.body.kind === "chart" && typeof saved.body.document === "string") {
    const chart = readChartWorkDocument(saved.body.document);
    if (chart.kind !== "ordinary") fail("PROTECTED", "请在原编辑器恢复受保护的图表。");
    return safeLabel(chart.visual.spec.title);
  }
  return safeLabel(saved.body.kind === "matrix" ? matrixBody(saved, library).spec.title : rankingBody(saved).dataset.title);
}

export function restoreChange(session: Session, args: z.infer<typeof restoreInput>) {
  editableHead(session, args);
  const head = session.revision(args);
  if (args.restoreVersion >= head.version) fail("NOT_HISTORY", "请选择比当前版更早的修订。");
  const saved = session.revision({ ...args, version: args.restoreVersion });
  const effect = { scope: "whole-work", from: head.version, restoreVersion: saved.version,
    currentTitle: title(head, args.library), restoredTitle: title(saved, args.library) };
  return { effect, summary: "将整份作品恢复为 v" + saved.version + " " + JSON.stringify(effect.restoredTitle) +
    " 的数据、样式和来源，另建 v" + (head.version + 1) + "。原有修订保留。" };
}
