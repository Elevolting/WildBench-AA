import { validId, type WorkSummary } from "../../../../shared/work-library";
import { normalizeDocument, type Item } from "../../../../shared/work-items";
import type { FigureRecovery } from "../figure-recovery";
import { saveMatrixFigure } from "./matrix-save-figure";
import type { CellEdit } from "./matrix-cell-recovery";
import { joinedDirectory, saveJoinedChange, type JoinedChange } from "../../joined-item";
import { joinedHeaders, matrixSelectionKey } from "../../work-session-headers";
import {
  MatrixDraftConflict, prepareMatrixWrite, readMatrixFile, serializeMatrixDraft,
  type MatrixDraft, type MatrixWriteSnapshot, type SavedMatrix,
} from "../../matrix-store";
import { workClient, WorkConflict } from "../work-client";
import { createDraft, MATRIX_PRESETS, readMatrixDocument } from "./matrix-documents";

type Menu = { id: string; title: string }[];

function identified(draft: MatrixDraft): MatrixDraft {
  // Replacing a sheet with a paste or a preset is NOT an edit of the old row IDs.
  // Never reuse position-based IDs for a new set of measurements.
  return {
    ...draft,
    rowIds: draft.rowIds ?? draft.spec.rows.map(() => crypto.randomUUID()),
    columnIds: draft.columnIds ?? draft.spec.measures.map(() => crypto.randomUUID()),
  };
}

function fresh(id: string, draft: MatrixDraft): Item {
  const { raw } = prepareMatrixWrite(identified(draft));
  return { id, version: 0, body: { id, kind: "matrix", document: normalizeDocument("matrix", raw) } };
}

function reserved() {
  const preset = MATRIX_PRESETS[0];
  return fresh("work-" + crypto.randomUUID(), createDraft(preset.spec, preset.id));
}

async function directory(library: string) {
  assertLibrary(library);
  const rows = await joinedDirectory();
  assertLibrary(library);
  return rows;
}

function active(row: WorkSummary) {
  return row.kind === "matrix" && row.trashed === false && validId(row.id) &&
    Number.isSafeInteger(row.version) && row.version > 0;
}

function menuOf(rows: WorkSummary[]): Menu {
  return rows.filter(active).map(({ id, title }) => ({ id, title }));
}

function exactVersion(rows: WorkSummary[], id: string) {
  const found = rows.filter(row => row.id === id);
  if (found.length !== 1 || !active(found[0])) {
    throw new WorkConflict("目标矩阵 " + id + " 已回收或不可用，未切换。请还原后刷新，或手动选择其他矩阵。");
  }
  return found[0].version;
}

function assertLibrary(library: string) {
  if (joinedHeaders()["X-WildBench-Library"] !== library) throw new WorkConflict("已切换工作库，操作已取消。");
}

// Keep only directory summaries + one body in memory. No browser draft, localStorage
// lookup, URL-supplied slot, or unselected matrix ever becomes a SQLite write target.
export class JoinedMatrices {
  private history?: JoinedChange;
  private constructor(readonly library: string, private menu: Menu, private item: Item) {}

  static async open(library: string) {
    const rows = await directory(library);
    const menu = menuOf(rows);
    const remembered = sessionStorage.getItem(matrixSelectionKey(library));
    const selected = menu.find(row => row.id === remembered) ?? menu[0];
    const shelf = new JoinedMatrices(library, menu, reserved());
    if (selected) await shelf.load(selected.id, rows);
    return shelf;
  }

  get id() { return this.item.id; }
  get version() { return this.item.version; }
  get canUndo() { return !!this.history; }
  get documents() { return this.menu; }
  get saved(): SavedMatrix {
    const raw = this.item.body.document;
    return { raw, draft: readMatrixFile(raw), issue: null };
  }

  private accept(item: Item, draft: MatrixDraft, history?: JoinedChange) {
    assertLibrary(this.library);
    this.item = item;
    this.history = history;
    const entry = { id: item.id, title: draft.spec.title };
    this.menu = this.menu.some(row => row.id === item.id)
      ? this.menu.map(row => row.id === item.id ? entry : row) : [entry, ...this.menu];
    try { sessionStorage.setItem(matrixSelectionKey(this.library), item.id); }
    catch { /* A tab-local bookmark failure cannot invalidate the server receipt. */ }
    return { draft, raw: item.body.document, issue: null };
  }

  // GET by ID can return a recycled body. Check the active identity and head
  // around the complete read (including asynchronous image decoding).
  private async load(id: string, rows: WorkSummary[]) {
    this.menu = menuOf(rows);
    const version = exactVersion(rows, id);
    const item = await workClient.read(id);
    assertLibrary(this.library);
    if (item?.id !== id || item.body?.id !== id || item.body.kind !== "matrix" || item.version !== version) {
      throw new WorkConflict("矩阵标识或版本已变化，未切换。请重新刷新。");
    }
    const draft = await readMatrixDocument(item.body.document);
    const latest = await directory(this.library);
    this.menu = menuOf(latest);
    if (exactVersion(latest, id) !== version || (this.id === id && this.version > version)) {
      throw new WorkConflict("读取期间矩阵版本已变化，未切换。请重新刷新。");
    }
    this.accept(item, draft, this.history?.after.id === id ? this.history : undefined);
  }

  async select(id: string) {
    assertLibrary(this.library);
    if (!this.menu.some(row => row.id === id)) throw new Error("请先刷新矩阵目录。");
    await this.load(id, await directory(this.library));
  }

  async refresh() {
    const rows = await directory(this.library);
    // Only a new, unsaved placeholder has no existing target to protect.
    const target = this.version ? this.id : rows.find(active)?.id;
    if (target) await this.load(target, rows);
    else this.menu = [];
  }

  async create(id: string, draft: MatrixDraft) {
    assertLibrary(this.library);
    const item = fresh(id, draft);
    const { after } = await saveJoinedChange(item, item.body.document);
    this.accept(after, readMatrixFile(after.body.document));
  }

  prepare(draft: MatrixDraft) {
    return prepareMatrixWrite(identified(draft));
  }

  async save(id: string | null, localBase: MatrixDraft, next: MatrixWriteSnapshot, edit?: CellEdit, figure?: FigureRecovery) {
    assertLibrary(this.library);
    if (this.id !== id) throw new MatrixDraftConflict("已切换矩阵，原稿未写入新表。");
    // A queued input is a delta against the last displayed optimistic draft.
    // Rebase that delta only, not the entire pre-merge sheet, on the next version.
    const selected = this.item;
    const base = { ...selected, body: { ...selected.body, document: serializeMatrixDraft(localBase) } };
    try {
      const change = figure ? await saveMatrixFigure(selected, next.raw, figure) :
        await saveJoinedChange(base, next.raw, edit?.entry.operation, edit?.attempted && serializeMatrixDraft(edit.attempted));
      // Selection (including A → B → A) can finish during the save. Never
      // replace the newly opened body, undo or bookmark with a late receipt.
      if (this.item !== selected) throw new MatrixDraftConflict("已切换或重读矩阵，请在原表核对待稿。");
      const { before, after } = change;
      const history = before === after ? this.history : before.version ? change : undefined;
      const draft = after.body.document === normalizeDocument("matrix", next.raw)
        ? next.draft : readMatrixFile(after.body.document);
      return this.accept(after, draft, history);
    } catch (error) {
      if (error instanceof WorkConflict) throw new MatrixDraftConflict(error.message);
      throw error;
    }
  }

  async undo() {
    assertLibrary(this.library);
    const change = this.history;
    if (!change || change.after.id !== this.id) throw new Error("没有可撤销的矩阵修改。");
    const { after } = await saveJoinedChange(change.after, change.before.body.document);
    this.accept(after, readMatrixFile(after.body.document));
  }
}
