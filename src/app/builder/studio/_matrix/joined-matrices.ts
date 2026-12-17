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
  private past: JoinedChange[] = [];
  private future: JoinedChange[] = [];
  private historyBusy = false;
  private constructor(readonly library: string, private menu: Menu, private item: Item) {}

  static async open(library: string, confirmedId?: string) {
    const rows = await directory(library);
    const menu = menuOf(rows);
    const remembered = sessionStorage.getItem(matrixSelectionKey(library));
    const selected = menu.find(row => row.id === remembered) ?? menu[0];
    const shelf = new JoinedMatrices(library, menu, reserved());
    if (confirmedId !== undefined) await shelf.load(confirmedId, rows);
    else if (selected) await shelf.load(selected.id, rows);
    return shelf;
  }

  get id() { return this.item.id; }
  get version() { return this.item.version; }
  get canUndo() { return this.past.length > 0 && !this.historyBusy; }
  get canRedo() { return this.future.length > 0 && !this.historyBusy; }
  get documents() { return this.menu; }
  get saved(): SavedMatrix {
    const raw = this.item.body.document;
    return { raw, draft: readMatrixFile(raw), issue: null };
  }

  private accept(item: Item, draft: MatrixDraft, keepHistory = false) {
    assertLibrary(this.library);
    this.item = item;
    if (!keepHistory) { this.past = []; this.future = []; }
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
    const keep = this.item.id === id && this.item.version === item.version && this.item.body.document === item.body.document;
    this.accept(item, draft, keep);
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
      if (before === after && (after.version !== selected.version || after.body.document !== selected.body.document)) {
        this.past = []; this.future = [];
      }
      if (before !== after) {
        if (before.version !== selected.version || before.body.document !== selected.body.document) this.past = [];
        if (before.version) this.past = [...this.past.slice(-23), change];
        this.future = [];
      }
      const draft = after.body.document === normalizeDocument("matrix", next.raw)
        ? next.draft : readMatrixFile(after.body.document);
      return this.accept(after, draft, true);
    } catch (error) {
      if (error instanceof WorkConflict) throw new MatrixDraftConflict(error.message);
      throw error;
    }
  }

  private async replay(direction: "undo" | "redo") {
    assertLibrary(this.library);
    const step = (direction === "undo" ? this.past : this.future).at(-1);
    if (!step || step.after.id !== this.id || this.historyBusy) throw new Error("没有可用的这一段本会话修改。");
    const selected = this.item;
    const target = direction === "undo" ? step.before : step.after;
    const same = (a: Item, b: Item) => a.id === b.id && a.body.id === b.body.id &&
      a.body.kind === b.body.kind && a.version === b.version && a.body.document === b.body.document;
    const check = () => {
      assertLibrary(this.library);
      if (this.item !== selected) throw new WorkConflict("已切换矩阵，请回原矩阵重新核对。");
    };
    this.historyBusy = true;
    try {
      const head = await workClient.read(selected.id);
      check();
      if (!same(head, selected)) {
        this.past = []; this.future = [];
        throw new WorkConflict("矩阵已被其他页面修改。历史动作未执行，请先刷新，再核对外部修改。");
      }
      // Restore a whole snapshot only via exact head CAS. Never use the
      // ordinary field-merging/retrying path for a history operation.
      const after = await workClient.save(head, target.body.document, {
        operationId: crypto.randomUUID(), verify: check,
      });
      check();
      const expected: Item = { ...head, version: head.version + 1,
        body: {...head.body, document:normalizeDocument("matrix",target.body.document)} };
      if (!same(after,expected)) throw new WorkConflict("矩阵历史回执不一致，请刷新核对，不自动重试。");
      if (direction === "undo") {
        this.past = this.past.slice(0,-1); this.future = [...this.future,step];
      } else {
        this.future = this.future.slice(0,-1); this.past = [...this.past,step];
      }
      this.accept(after,readMatrixFile(after.body.document),true);
    } finally { this.historyBusy = false; }
  }

  async undo() { await this.replay("undo"); }
  async redo() { await this.replay("redo"); }
}
