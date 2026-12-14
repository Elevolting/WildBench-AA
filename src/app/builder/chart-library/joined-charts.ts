import type { Item } from "../../../shared/work-items";
import type { WorkSummary } from "../../../shared/work-library";
import { joinedDirectory, saveJoinedChange, type JoinedChange } from "../joined-item";
import { saveChartTheme, saveChartTitle } from "../joined-chart-theme";
import { joinedHeaders } from "../work-session-headers";
import { stageTitle, sameExceptTitle, applyValue, forgetEdit, manualClear, readEdits, stageTheme, verifyEdit, withTheme, type ChartEdit, type Theme } from "./theme-recovery";
import { workClient, WorkConflict } from "../studio/work-client";
import { warnUntilSaved } from "../use-unsaved-warning";
import { readChartDocument, serializeChartDocument } from "./chart-document";
import { chartCopy, dismissCopy, pendingCopies, type CopyIntent } from "./chart-copy-intent";
import type { LibraryCard } from "./chart-library-session";

type Status = "template" | "loading" | "saving" | "saved" | "conflict" | "failed";
interface State {
  rows: Pick<WorkSummary, "id" | "title" | "version">[];
  status: Status;
  error: string;
  base?: Item;
  undo?: JoinedChange;
  dirty: boolean;
  edits?: ReturnType<typeof readEdits>;
  review?: ChartEdit;
  copies?: ReturnType<typeof pendingCopies>;
  copying?: CopyIntent;
  dirtyBeforeCopy?: boolean;
}

function cardOf(item: Item): LibraryCard {
  if (item.body.kind !== "chart" || item.id !== item.body.id || !(item.version > 0)) {
    throw new WorkConflict("工作库图表回执无效。");
  }
  return { id: item.id, source: "工作库", needsDownload: false, ...readChartDocument(item.body.document) };
}

// The work library remains the only source of cards. Browser recovery can
// supply only one pending theme enum or title for the explicitly selected existing ID.
export function joinedCharts(show: (card: LibraryCard) => void, notify: () => void) {
  const library = joinedHeaders()["X-WildBench-Library"];
  function source(base: Item, card: LibraryCard) {
    if (!library || library !== joinedHeaders()["X-WildBench-Library"] || base.id !== card.id || !base.version) {
      throw new WorkConflict("工作库或原图已切换，请重新读取。");
    }
    return { library, id: base.id, version: base.version, kind: card.spec.kind };
  }
  let state: State = { rows: [], status: "template", error: "", dirty: false };
  let pending: Promise<boolean> | undefined;
  const change = (next: Partial<State>) => {
    state = { ...state, ...next };
    notify();
  };
  function loaded(base: Item, undo?: JoinedChange, directory = state.rows) {
    const card = cardOf(base);
    const rows = directory.filter(row => row.id !== base.id);
    rows.push({ id: base.id, title: card.spec.title, version: base.version });
    state = { rows, base, undo, copies: pendingCopies(library), edits: readEdits(source(base, card)), status: "saved", error: "", dirty: false };
    show(card);
  }
  function run(write: boolean, job: () => Promise<void>) {
    if (pending) return;
    const release = warnUntilSaved();
    pending = Promise.resolve().then(job).then(() => true, error => {
      change({ status: error instanceof WorkConflict ? "conflict" : "failed",
        error: error instanceof Error ? error.message : String(error) });
      return false;
    }).finally(() => { pending = undefined; release(); });
    change({ status: write ? "saving" : "loading", error: "" });
  }
  function checkLibrary() {
    if (!library || joinedHeaders()["X-WildBench-Library"] !== library) {
      throw new WorkConflict("工作库已切换，请重新选择图表。");
    }
  }
  function activeVersion(items: WorkSummary[], id: string) {
    const matches = items.filter(item => item.id === id);
    const row = matches[0];
    if (!row || row.trashed) throw new WorkConflict("图表已移除，请在工作库核对后再读取。");
    if (matches.length !== 1 || row.kind !== "chart" || row.trashed !== false ||
        !Number.isSafeInteger(row.version) || row.version < 1) {
      throw new WorkConflict("图表身份或版本不一致，请刷新后重新选择。");
    }
    return row.version;
  }
  function refresh(id?: string) {
    run(false, async () => {
      checkLibrary();
      const items = await joinedDirectory();
      checkLibrary();
      const visible = (row: WorkSummary) => row.kind === "chart" && row.trashed === false;
      if (!id) {
        change({ rows: items.filter(visible), copies: pendingCopies(library), status: state.base ? "saved" : "template" });
        return;
      }
      // Detail reads can return a trashed revision. Keep the previous card and
      // pending edits intact until both active listings agree with the body.
      const version = activeVersion(items, id);
      const base = await workClient.read(id);
      checkLibrary();
      const latest = await joinedDirectory();
      checkLibrary();
      if (activeVersion(latest, id) !== version || base?.id !== id || base.body?.id !== id ||
          base.body.kind !== "chart" || base.version !== version) {
        throw new WorkConflict("图表已变化，请刷新后重新选择。");
      }
      loaded(base, state.undo?.after.id === id ? state.undo : undefined, latest.filter(visible));
    });
  }
  function checkFile(file: ChartEdit) {
    if (!state.base || !state.edits?.files.includes(file) || (state.review && state.review !== file)) {
      throw new WorkConflict("当前待稿已变化，请重新读取原图。");
    }
    const base = state.base;
    const card = cardOf(base);
    const src = source(base, card);
    const op = file.entry.operation;
    if (src.id !== op.id || src.library !== op.library || src.kind !== file.entry.kind || src.version < op.baseVersion) {
      throw new WorkConflict("待稿与原图不符，未写入。");
    }
    return { base, card };
  }
  function preview(file: ChartEdit) {
    return applyValue(checkFile(file).card, file, file.entry.target);
  }
  function fail(error: unknown) {
    change({ status: "failed", error: error instanceof Error ? error.message : String(error) });
  }
  function reviewEdit(file: ChartEdit) {
    if (pending || state.dirty) return;
    try {
      const card = preview(file);
      verifyEdit(file);
      state = { ...state, dirty: true, review: file, status: "failed", error: "已恢复到预览，尚未写入。请核对后重试原图。" };
      show(card);
    } catch (error) { fail(error); }
  }
  function discardEdit(file: ChartEdit) {
    if (pending || state.copying || (state.dirty && !state.review)) return false;
    try {
      const { base } = checkFile(file);
      manualClear(file);
      loaded(base, state.undo);
      // The discarded intent may already have committed despite a lost receipt.
      refresh(base.id);
      return true;
    } catch (error) {
      fail(error);
      return false;
    }
  }
  function retryEdit(file: ChartEdit) {
    if (pending || state.copying || state.review !== file) return;
    run(true, async () => {
      const { base, card } = checkFile(file);
      verifyEdit(file);
      const { operation, original, target, attempted } = file.entry;
      const document = (value: string) => serializeChartDocument(applyValue(card, file, value));
      const submit = file.entry.field === "title" ? saveChartTitle : saveChartTheme;
      const start = { ...base, body: { ...base.body, document: document(original) } };
      const change = await submit(start, document(target), operation, attempted && document(attempted));
      try { forgetEdit(file); } catch { /* A confirmed write stays confirmed; retain replaced records. */ }
      loaded(change.after, change.before === change.after ? state.undo : change);
    });
  }
  function setTheme(current: LibraryCard, target: Theme) {
    if (pending || state.copying || current.appearance.theme === target) return;
    const draft = withTheme(current, target);
    if (!state.base?.version || state.dirty && !state.review) return save(draft);
    const prior = state.review;
    if (prior?.entry.field === "title" || (!prior && state.edits?.files.length)) {
      return fail("请先恢复或处理待核对的图表修改。此次选择未保存。");
    }
    try {
      const src = source(state.base, current);
      const edit = stageTheme(src, current.appearance.theme, target, prior);
      startEdit(edit, draft);
    } catch (error) { fail(error); }
  }
  function startEdit(edit: ChartEdit, draft: LibraryCard) {
    const edits = readEdits(source(state.base!, draft));
    edits.files = [edit, ...edits.files.filter(f => f.entry.field !== edit.entry.field ||
      f.entry.operation.operationId !== edit.entry.operation.operationId)];
    state = { ...state, dirty: true, edits, review: edit };
    show({ ...draft, needsDownload: false });
    retryEdit(edit);
  }
  // Only an explicit Apply from the editor can create a pending title. Never
  // put row data, metadata, fresh templates or multi-field edits into this slot.
  function applyVisual(draft: LibraryCard) {
    if (pending || state.copying) return false;
    const base = state.base;
    const prior = state.review;
    if (base?.version && draft.id === base.id && (!state.dirty || prior)) {
      if (state.edits?.files.length && prior?.entry.field !== "title") {
        fail("请先处理待核对的图表修改。编辑器内的内容尚未应用。");
        return false;
      }
      try {
        const original = cardOf(base);
        const target = draft.spec.title;
        if (sameExceptTitle(original, draft) && (prior || original.spec.title !== target)) {
          const edit = stageTitle(source(base, original), original.spec.title, target, prior);
          startEdit(edit, draft);
          return true;
        }
        if (prior) {
          fail("当前只能继续修改待核对的标题。其他改动仍在编辑器中，尚未应用。");
          return false;
        }
      } catch (error) { fail(error); return false; }
    }
    save(draft);
    return true;
  }
  // A failed fork is not a new selection. Keep the source and any pending
  // edit intact, with a downloadable preview, until its exact copy is proved.
  function forkChart(card?: LibraryCard, file?: CopyIntent) {
    if (pending || (!card && (!file || !state.copies?.files.includes(file) ||
        (state.dirty && state.copying?.operationId !== file.operationId)))) return;
    const prior = file ?? state.copying ?? state.copies?.files.find(f => f.source === card?.id);
    const base = state.base;
    run(!!card, async () => {
      let view = state;
      const verify = () => {
        checkLibrary();
        if (view !== state || (card && base && card.id !== base.id)) throw new WorkConflict("图表已切换，请核对副本。");
      };
      const input = card && { source: card.id, version: base?.version ?? 0, document: serializeChartDocument(card) };
      const saved = await chartCopy(library, prior, input, verify, intent => {
        change({ dirty: true, dirtyBeforeCopy: state.dirtyBeforeCopy ?? state.dirty, copying: intent, copies: pendingCopies(library) });
        view = state;
      });
      verify();
      loaded(saved);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    });
  }
  function abandonCopy(file: CopyIntent) {
    if (pending || !state.copies?.files.includes(file) ||
        (state.copying && state.copying.operationId !== file.operationId)) return;
    run(false, async () => {
      const view = state;
      const verify = () => {
        checkLibrary();
        if (view !== state) throw new WorkConflict("图表已切换。");
      };
      await dismissCopy(library, file, verify);
      verify();
      change({ copying: undefined, dirty: state.dirtyBeforeCopy ?? state.dirty, dirtyBeforeCopy: undefined,
        copies: pendingCopies(library), status: "failed", error: "仅移除本机核对记录。副本是否已写入请在作品中心核对。" });
    });
  }
  function save(card: LibraryCard, fork = false) {
    if (pending) return;
    if (fork) return forkChart(card);
    if (state.copying) return;
    const copy = !state.base || card.id !== state.base.id;
    if (!copy && state.edits?.files.length) return fail("请先处理待核对的图表修改。此次修改未保存。");
    const id = copy ? (card.source === null ? "custom-" + crypto.randomUUID() : card.id) : card.id;
    const draft = { ...card, id, source: "工作库", needsDownload: false };
    const base: Item = copy ? { id, version: 0, body: { kind: "chart", id, document: "" } } : state.base!;
    const last = copy ? undefined : state.undo;
    state = { ...state, base, undo: last, dirty: true, edits: undefined, review: undefined };
    show(draft);
    run(true, async () => {
      const result = await saveJoinedChange(base, serializeChartDocument(draft));
      loaded(result.after, result.before === result.after ? last : result.before.version ? result : undefined);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    });
  }
  function undo() {
    const last = state.undo;
    if (!last || state.dirty || state.edits?.files.length) return;
    run(true, async () => {
      // Inverse against the acknowledged commit, not the stale editing base.
      const result = await saveJoinedChange(last.after, last.before.body.document);
      loaded(result.after);
    });
  }
  function reset() {
    state = { rows: state.rows, copies: state.copies, status: "template", error: "", dirty: false };
  }
  return {
    read: () => state, refresh, save, abandonCopy, checkCopy: (file: CopyIntent) => forkChart(undefined, file), reset, undo, setTheme, applyVisual, preview, reviewEdit, retryEdit, discardEdit,
    blocked: () => !!pending || state.dirty,
    pending: () => pending ? [pending] : [],
  };
}
