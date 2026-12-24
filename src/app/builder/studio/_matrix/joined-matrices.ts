import { validId, type WorkSummary } from "../../../../shared/work-library";
import { normalizeDocument, type Item } from "../../../../shared/work-items";
import { isIntervalMatrixWorkText } from "../../../../shared/matrix-interval-work";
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
import { checkArtworkImages } from "../../matrix-artwork";
import { prepareStudioIntervalMatrix, readStudioIntervalMatrix, readStudioMatrixItem, saveStudioIntervalItem,
  StudioIntervalSaveUnconfirmed, StudioPrivateMatrixSelection, verifyStudioIntervalSave } from "./studio-interval-work";

type Menu = { id: string; title: string }[];
type IntervalIntent = { action: "edit" | "create" } | { action: "undo" | "redo"; step: JoinedChange };
type IntervalAttempt = IntervalIntent & { selected: Item; base: Item; next: string; operationId: string };
export type PendingIntervalReceipt = { targetId: string; baseVersion: number; wire: string; action: IntervalIntent["action"] };

const intervalPendingMessage = "区间原操作尚未核实。请先只读核对，或下载待稿后明确放弃；不会重发。";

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

function readStudioMatrixSnapshot(text: string): MatrixDraft {
  return isIntervalMatrixWorkText(text) ? readStudioIntervalMatrix(text) : readMatrixFile(text);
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

function exactEntry(rows: WorkSummary[], id: string) {
  const found = rows.filter(row => row.id === id);
  if (found.length !== 1 || !active(found[0])) {
    throw new WorkConflict("目标矩阵 " + id + " 已回收或不可用，未切换。请还原后刷新，或手动选择其他矩阵。");
  }
  return found[0];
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
  private intervalBusy = false;
  private intervalAttempt?: IntervalAttempt;
  private unopened?: string;
  private constructor(readonly library: string, private menu: Menu, private item: Item) {}

  static async open(library: string, confirmedId?: string, stillCurrent = () => true) {
    const rows = await directory(library);
    if (!stillCurrent()) throw new WorkConflict("已离开矩阵入口，未打开原目标。");
    const menu = menuOf(rows);
    let remembered: string | null = null;
    try { remembered = sessionStorage.getItem(matrixSelectionKey(library)); }
    catch { /* A tab that cannot read storage can still use the directory. */ }
    const selected = confirmedId ?? remembered ?? menu[0]?.id;
    const shelf = new JoinedMatrices(library, menu, reserved());
    if (selected === undefined) return shelf;
    const origin = confirmedId !== undefined ? "指定" : remembered !== null ? "上次选择" : "默认";
    if (!menu.some(row => row.id === selected)) {
      shelf.unopened = origin + "的矩阵已回收或不可用，未打开其他作品。请选择其他矩阵或去作品中心核对。";
      return shelf;
    }
    try {
      await shelf.load(selected, rows, undefined, confirmedId !== undefined, stillCurrent);
    } catch (issue) {
      if (!(issue instanceof StudioPrivateMatrixSelection)) throw issue;
      shelf.unopened = origin + "的" + issue.message;
    }
    return shelf;
  }

  get entryIssue() { return this.unopened; }
  startOrdinaryDraft() {
    assertLibrary(this.library);
    if (this.version || !this.unopened) return;
    this.unopened = undefined; // explicit v0 UI only, no write or bookmark
  }
  get id() { return this.item.id; }
  get version() { return this.item.version; }
  get canUndo() { return this.past.length > 0 && !this.historyBusy && !this.intervalBusy && !this.intervalAttempt; }
  get canRedo() { return this.future.length > 0 && !this.historyBusy && !this.intervalBusy && !this.intervalAttempt; }
  get pendingIntervalReceipt(): PendingIntervalReceipt | undefined {
    const attempt = this.intervalAttempt;
    return attempt && this.item === attempt.selected && joinedHeaders()["X-WildBench-Library"] === this.library
      ? { targetId: attempt.base.id, baseVersion: attempt.base.version, wire: attempt.next, action: attempt.action } : undefined;
  }

  private noIntervalReceipt() {
    if (this.intervalBusy || this.intervalAttempt) throw new MatrixDraftConflict(intervalPendingMessage);
  }

  private async sendInterval(selected: Item, base: Item, next: string, intent: IntervalIntent) {
    this.noIntervalReceipt();
    const attempt = { ...intent, selected, base, next, operationId: crypto.randomUUID() };
    const current = () => this.item === selected && joinedHeaders()["X-WildBench-Library"] === this.library;
    this.intervalBusy = true;
    try {
      return await saveStudioIntervalItem(this.library, base, next, attempt.operationId, current);
    } catch (problem) {
      if (current() && problem instanceof StudioIntervalSaveUnconfirmed) this.intervalAttempt = attempt;
      throw problem;
    } finally { this.intervalBusy = false; }
  }

  async verifyPendingIntervalReceipt() {
    assertLibrary(this.library);
    const attempt = this.intervalAttempt;
    if (!attempt || this.intervalBusy || this.item !== attempt.selected) throw new WorkConflict(intervalPendingMessage);
    const current = () => this.intervalAttempt === attempt && this.item === attempt.selected &&
      joinedHeaders()["X-WildBench-Library"] === this.library;
    this.intervalBusy = true;
    try {
      const after = await verifyStudioIntervalSave(this.library, attempt.base, attempt.next, attempt.operationId, current);
      if (!current()) throw new WorkConflict(intervalPendingMessage);
      const draft = readStudioIntervalMatrix(after.body.document);
      if (attempt.action === "edit") {
        this.past = [...this.past.slice(-23), { before: attempt.base, after }];
        this.future = [];
        this.accept(after, draft, true);
      } else if ("step" in attempt) this.finishHistory(attempt.action, attempt.step, after, draft);
      else this.accept(after, draft);
      this.intervalAttempt = undefined;
    } finally { this.intervalBusy = false; }
  }

  /** Explicitly forget the tab's attempt only after a fresh read. This cannot
   * undo any actual committed write or start a replacement operation. */
  async abandonPendingIntervalReceipt() {
    assertLibrary(this.library);
    const attempt = this.intervalAttempt;
    if (!attempt || this.intervalBusy || this.item !== attempt.selected) throw new WorkConflict(intervalPendingMessage);
    this.intervalBusy = true;
    try {
      const rows = await directory(this.library);
      const target = this.version ? this.id : rows.find(active)?.id;
      if (target) await this.load(target, rows, attempt);
      else this.menu = menuOf(rows);
      this.intervalAttempt = undefined;
    } finally { this.intervalBusy = false; }
  }
  get documents() { return this.menu; }
  get saved(): SavedMatrix {
    const raw = this.item.body.document;
    return { raw, draft: readStudioMatrixSnapshot(raw), issue: null };
  }

  private accept(item: Item, draft: MatrixDraft, keepHistory = false) {
    assertLibrary(this.library);
    this.item = item;
    this.unopened = undefined;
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
  private async load(id: string, rows: WorkSummary[], abandoning?: IntervalAttempt, intervalAccess = true, stillCurrent = () => true) {
    const check = () => {
      if (!stillCurrent()) throw new WorkConflict("已离开矩阵入口，未打开原目标。");
    };
    check();
    this.menu = menuOf(rows);
    const listing = exactEntry(rows, id);
    const { version } = listing;
    let item: Item;
    try {
      item = await readStudioMatrixItem(this.library, id, stillCurrent, intervalAccess);
    } catch (issue) {
      if (issue instanceof StudioPrivateMatrixSelection) throw issue.withDirectorySummary(listing);
      throw issue;
    }
    assertLibrary(this.library);
    if (item?.id !== id || item.body?.id !== id || item.body.kind !== "matrix" || item.version !== version) {
      throw new WorkConflict("矩阵标识或版本已变化，未切换。请重新刷新。");
    }
    const interval = isIntervalMatrixWorkText(item.body.document);
    if (interval && !intervalAccess) throw new StudioPrivateMatrixSelection(id, undefined, listing);
    const draft = interval ? readStudioIntervalMatrix(item.body.document) : await readMatrixDocument(item.body.document);
    if (interval && draft.artwork) await checkArtworkImages(draft.artwork);
    const latest = await directory(this.library);
    check();
    this.menu = menuOf(latest);
    if (exactEntry(latest, id).version !== version || (this.id === id && this.version > version)) {
      throw new WorkConflict("读取期间矩阵版本已变化，未切换。请重新刷新。");
    }
    if (!abandoning) this.noIntervalReceipt();
    else if (this.intervalAttempt !== abandoning || this.item !== abandoning.selected) throw new WorkConflict(intervalPendingMessage);
    const keep = this.item.id === id && this.item.version === item.version && this.item.body.document === item.body.document;
    this.accept(item, draft, keep);
  }

  async select(id: string, stillCurrent = () => true) {
    assertLibrary(this.library);
    this.noIntervalReceipt();
    if (!this.menu.some(row => row.id === id)) throw new Error("请先刷新矩阵目录。");
    const currentInterval = this.id === id && this.version > 0 && isIntervalMatrixWorkText(this.item.body.document);
    await this.load(id, await directory(this.library), undefined, currentInterval, stillCurrent);
  }

  async refresh() {
    this.noIntervalReceipt();
    const rows = await directory(this.library);
    // With an unopened directory or a new draft, refresh only the list.
    // A different body must not become active without a user selection.
    if (!this.version) { this.menu = menuOf(rows); return; }
    await this.load(this.id, rows, undefined, isIntervalMatrixWorkText(this.item.body.document));
  }

  async create(id: string, draft: MatrixDraft) {
    assertLibrary(this.library);
    this.noIntervalReceipt();
    if (draft.intervalTransfer) {
      const previous = this.item;
      const item: Item = { id, version: 0, body: { id, kind: "matrix", document: "" } };
      const after = await this.sendInterval(previous, item, prepareStudioIntervalMatrix(draft).raw, { action: "create" });
      this.accept(after, readStudioIntervalMatrix(after.body.document));
      return;
    }
    const item = fresh(id, draft);
    const { after } = await saveJoinedChange(item, item.body.document);
    this.accept(after, readMatrixFile(after.body.document));
  }

  prepare(draft: MatrixDraft) {
    return draft.intervalTransfer ? prepareStudioIntervalMatrix(draft) : prepareMatrixWrite(identified(draft));
  }

  async save(id: string | null, localBase: MatrixDraft, next: MatrixWriteSnapshot, edit?: CellEdit, figure?: FigureRecovery, participantAdd?:()=>void) {
    assertLibrary(this.library);
    this.noIntervalReceipt();
    if (this.id !== id) throw new MatrixDraftConflict("已切换矩阵，原稿未写入新表。");
    // A queued input is a delta against the last displayed optimistic draft.
    // Rebase that delta only, not the entire pre-merge sheet, on the next version.
    const selected = this.item;
    const interval = isIntervalMatrixWorkText(selected.body.document);
    try {
      let change: JoinedChange;
      if (participantAdd) {
        // An explicit addition was confirmed against one existing revision. Never merge/retry it against a different head.
        const check=()=>{ participantAdd(); assertLibrary(this.library);
          if(this.item!==selected)throw new WorkConflict("原矩阵已切换或重读，不能继续本次新增。"); };
        check();
        if(!selected.version || selected.body.kind!=="matrix" || selected.body.id!==selected.id || interval ||
            localBase.spec.kind!=="matrix" || localBase.boxTransfer || localBase.intervalTransfer || next.draft.boxTransfer ||
            next.draft.intervalTransfer || next.draft.spec.kind!=="matrix" || edit || figure ||
            normalizeDocument("matrix",serializeMatrixDraft(localBase))!==selected.body.document){
          throw new WorkConflict("新增需要已保存且与确认时完全相同的普通矩阵，未合并其他版本。");
        }
        const head=await workClient.read(selected.id);
        check();
        if(head.id!==selected.id || head.body.id!==selected.id || head.body.kind!=="matrix" ||
            head.version!==selected.version || head.body.document!==selected.body.document){
          throw new WorkConflict("原矩阵版本或正文已变化；请保留输入并重新核对，没有覆盖新版本。");
        }
        const expected=normalizeDocument("matrix",next.raw);
        const after=await workClient.save(head,expected,{operationId:crypto.randomUUID(),verify:check,sendOnce:true});
        check();
        if(after.id!==head.id || after.body.id!==head.id || after.body.kind!=="matrix" ||
            after.version!==head.version+1 || after.body.document!==expected){
          throw new Error("未核实本次参评行的原矩阵回执；请只读核对，不重复添加。");
        }
        change={before:head,after};
      } else if (interval || localBase.intervalTransfer || next.draft.intervalTransfer) {
        if (!interval || !localBase.intervalTransfer || !next.draft.intervalTransfer || edit || figure ||
            prepareStudioIntervalMatrix(localBase).raw !== selected.body.document) {
          throw new WorkConflict("只能在私有区间原表上保存完整待稿；不并入旧编辑或替换整表。");
        }
        const after = await this.sendInterval(selected, selected, next.raw, { action: "edit" });
        change = { before: after.version === selected.version ? after : selected, after };
      } else {
        const base = { ...selected, body: { ...selected.body, document: serializeMatrixDraft(localBase) } };
        change = figure ? await saveMatrixFigure(selected, next.raw, figure) :
          await saveJoinedChange(base, next.raw, edit?.entry.operation, edit?.attempted && serializeMatrixDraft(edit.attempted));
      }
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
      const draft = after.body.document === (interval ? next.raw : normalizeDocument("matrix", next.raw))
        ? next.draft : readStudioMatrixSnapshot(after.body.document);
      return this.accept(after, draft, true);
    } catch (error) {
      if (error instanceof WorkConflict) throw new MatrixDraftConflict(error.message);
      throw error;
    }
  }

  private finishHistory(direction: "undo" | "redo", step: JoinedChange, after: Item, draft: MatrixDraft) {
    if (direction === "undo") {
      this.past = this.past.slice(0,-1); this.future = [...this.future,step];
    } else {
      this.future = this.future.slice(0,-1); this.past = [...this.past,step];
    }
    this.accept(after, draft, true);
  }

  private async replay(direction: "undo" | "redo") {
    assertLibrary(this.library);
    this.noIntervalReceipt();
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
    const interval = isIntervalMatrixWorkText(selected.body.document);
    try {
      const head = interval ? await readStudioMatrixItem(this.library, selected.id, () => this.item === selected)
        : await workClient.read(selected.id);
      check();
      if (!same(head, selected)) {
        this.past = []; this.future = [];
        throw new WorkConflict("矩阵已被其他页面修改。历史动作未执行，请先刷新，再核对外部修改。");
      }
      // Restore a whole snapshot only via exact head CAS. Never use the
      // ordinary field-merging/retrying path for a history operation.
      const after = interval
        ? await this.sendInterval(selected, head, target.body.document, { action: direction, step })
        : await workClient.save(head, target.body.document, { operationId: crypto.randomUUID(), verify: check });
      check();
      const expected: Item = { ...head, version: head.version + 1,
        body: {...head.body, document:normalizeDocument("matrix",target.body.document, interval ? "private-work" : "ordinary")} };
      if (!same(after,expected)) throw new WorkConflict("矩阵历史回执不一致，请刷新核对，不自动重试。");
      this.finishHistory(direction, step, after, readStudioMatrixSnapshot(after.body.document));
    } finally { this.historyBusy = false; }
  }

  async undo() { await this.replay("undo"); }
  async redo() { await this.replay("redo"); }
}
