import { asStaticChartTemplate } from "./template-captions";
import { isNativeObservationSpec } from "../../../shared/charts/native-observation-order";
import type { Item } from "../../../shared/work-items";
import type { WorkSummary } from "../../../shared/work-library";
import { joinedDirectory, saveJoinedChange, type JoinedChange } from "../joined-item";
import { ownedFigureUndo, type ConfirmedFigureUndo } from "../figure-undo";
import { saveChartFigure, saveChartTheme, saveChartTitle } from "../joined-chart-theme";
import { joinedHeaders, pinWorkDestination } from "../work-session-headers";
import { stageFigure, stageTitle, sameExceptTitle, applyValue, forgetEdit, manualClear, readEdits, stageTheme, verifyEdit, withTheme, type ChartEdit, type Theme } from "./theme-recovery";
import { workClient, WorkConflict } from "../studio/work-client";
import { warnUntilSaved } from "../use-unsaved-warning";
import { serializeChartDocument } from "./chart-document";
import { isProtectedChartWorkText, protectedChartWorkKind, readChartWorkDocument } from "../../../shared/charts/chart-work-document";
import { readProtectedBoxDocument, type ProtectedBoxDocument } from "../../../shared/charts/protected-box-document";
import { saveProtectedBoxEdit } from "./save-protected-box-edit";
import { readProtectedIntervalDocument, type ProtectedIntervalDocument } from "../../../shared/charts/protected-interval-document";
import { readGalleryChartItem } from "./protected-interval-chart-work";
import { saveProtectedIntervalEdit } from "./save-protected-interval-edit";
import { setGalleryIntervalLink } from "./chart-open-link";
import { chartCopy, dismissCopy, pendingCopies, templatePreview, type CopyIntent } from "./chart-copy-intent";
import type { FigureStyle } from "../../../shared/figure-style";
import { styleKey, styleValue, withFigure } from "./figure-field";
import type { LibraryCard } from "./chart-library-session";

type Status = "template" | "loading" | "saving" | "saved" | "conflict" | "failed";
interface State {
  rows: Pick<WorkSummary, "id" | "title" | "version">[];
  status: Status;
  error: string;
  base?: Item;
  undo?: JoinedChange;
  confirmedUndo?: ConfirmedFigureUndo;
  dirty: boolean;
  edits?: ReturnType<typeof readEdits>;
  review?: ChartEdit;
  copies?: ReturnType<typeof pendingCopies>;
  copying?: CopyIntent;
  dirtyBeforeCopy?: boolean;
  templateDraft?: LibraryCard;
  previewOrigin?: string;
  protectedInterval?: true;
}

/** The recovery shelf alone is not a draft. After a cold open we still show
 * the saved revision until the user explicitly restores a pending preview. */
export function isFigureDraft(work?: State) {
  return !!work?.dirty && (!!work.templateDraft || work.review?.entry.field === "figure");
}

function cardOf(item: Item, intervalLibrary?: string): LibraryCard {
  if (item.body.kind !== "chart" || item.id !== item.body.id || !(item.version > 0)) {
    throw new WorkConflict("工作库图表回执无效。");
  }
  const kind = protectedChartWorkKind(item.body.document);
  if (kind === "protected-paired") throw new WorkConflict("请用原工作库中的受保护原生配对专用入口打开。");
  if (kind === "protected-linked") throw new WorkConflict("请用原工作库中的受保护档位连线专用入口打开。");
  if (kind === "protected-interval" && !intervalLibrary) throw new WorkConflict("请用工作库中的受保护区间专用入口打开。");
  if (intervalLibrary && kind !== "protected-interval") throw new WorkConflict("所选作品不是受保护区间；请使用普通图表入口。");
  const document = readChartWorkDocument(item.body.document);
  const card = { id: item.id, source: "工作库", needsDownload: false, ...document.visual };
  if (document.kind === "protected-interval") {
    if (document.protectedDocument.privateOrigin.source.library !== intervalLibrary) {
      throw new WorkConflict("区间原始来源不在当前工作库；已停止打开。");
    }
    return { ...card, protectedInterval: document.protectedDocument };
  }
  return document.kind === "protected-box" ? { ...card, protectedBox: document.protectedDocument } : card;
}

// The work library remains the only source of cards. Browser recovery can
// supply only one pending field for the explicitly selected existing ID.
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
  // Reset may produce exactly the same target as undo. Retain the explicit
  // action for this live edit (including its retry), never infer it from a
  // matching value or from a browser record after a restart.
  const resets = new WeakSet<ChartEdit>();
  const change = (next: Partial<State>) => {
    state = { ...state, ...next };
    notify();
  };
  function loaded(base: Item, undo?: JoinedChange, directory = state.rows, confirmedUndo?: ConfirmedFigureUndo,
    previewOrigin?: string, intervalLibrary?: string) {
    const card = cardOf(base, intervalLibrary);
    const rows = directory.filter(row => row.id !== base.id);
    rows.push({ id: base.id, title: card.spec.title, version: base.version });
    // A same-looking style on a later revision is not proof of authorship.
    // Expire both undo affordances if the confirmed version moved.
    if (state.confirmedUndo && undo === state.undo) {
      if (base.version === state.confirmedUndo.version && base.id === state.confirmedUndo.workKey) confirmedUndo = state.confirmedUndo;
      else undo = undefined;
    }
    state = { rows, base, undo, confirmedUndo, previewOrigin, copies: pendingCopies(library),
      edits: card.protectedBox || card.protectedInterval ? undefined : readEdits(source(base, card)),
      protectedInterval: card.protectedInterval ? true : undefined, status: "saved", error: "", dirty: false };
    setGalleryIntervalLink(card.protectedInterval ? base.id : undefined);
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
  function refresh(id?: string, protectedInterval?: { version?: number }) {
    if (!id && state.templateDraft) {
      const template = state.templateDraft;
      reset();
      show(template);
    }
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
      if (protectedInterval?.version !== undefined && version !== protectedInterval.version) {
        throw new WorkConflict("所选区间图版本已变化，请刷新目录并重新选择。");
      }
      const reading = state;
      const stillReading = () => state === reading && joinedHeaders()["X-WildBench-Library"] === library;
      const base = protectedInterval
        ? await readGalleryChartItem(library!, id, stillReading)
        : await workClient.read(id).catch(error => {
          if (error instanceof Error && error.message.endsWith("PRIVATE_INTERVAL_CHART_REQUIRED")) {
            throw new WorkConflict("此作品须从「打开受保护区间」核对后打开。");
          }
          throw error;
        });
      if (protectedInterval && !stillReading()) throw new WorkConflict("区间图打开已取消，未替换当前预览。");
      checkLibrary();
      const latest = await joinedDirectory();
      checkLibrary();
      if (activeVersion(latest, id) !== version || base?.id !== id || base.body?.id !== id ||
          base.body.kind !== "chart" || base.version !== version) {
        throw new WorkConflict("图表已变化，请刷新后重新选择。");
      }
      if (protectedInterval && !stillReading()) throw new WorkConflict("区间图打开已取消，未替换当前预览。");
      loaded(base, state.undo?.after.id === id && (!protectedInterval || state.undo.after.version === base.version)
        ? state.undo : undefined, latest.filter(visible), undefined, undefined, protectedInterval ? library : undefined);
    });
  }
  function checkFile(file: ChartEdit) {
    if (state.base && isProtectedChartWorkText(state.base.body.document)) throw new WorkConflict("受保护图表请用专用编辑入口。");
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
      const submit = file.entry.field === "title" ? saveChartTitle
        : file.entry.field === "figure" ? saveChartFigure : saveChartTheme;
      const start = { ...base, body: { ...base.body, document: document(original) } };
      const change = await submit(start, document(target), operation, attempted && document(attempted));
      try { forgetEdit(file); } catch { /* A confirmed write stays confirmed; retain replaced records. */ }
      if (file.entry.field === "figure") {
        // saveChartFigure verifies the operation against the activity head.
        // A read-only match or an already-superseded receipt is never an undo grant.
        const ownsHead = (!operation.undoOf || resets.has(file)) && change.before !== change.after &&
          change.after.version === change.before.version + 1;
        loaded(change.after, ownsHead ? change : undefined, state.rows, ownsHead ? {
          workKey: operation.id, libraryId: operation.library, operationId: operation.operationId,
          version: change.after.version, before: styleValue(original), after: styleValue(target),
        } : undefined);
      } else loaded(change.after, change.before === change.after ? state.undo : change);
    });
  }
  function setFigure(current: LibraryCard, target?: FigureStyle, intent?: { undoOf?: string; reset?: true }) {
    if (current.protectedBox || current.protectedInterval) { fail("受保护图表暂不支持通用样式覆盖，请保留原图。"); return false; }
    if (pending || state.copying || state.dirty || state.edits?.files.length) return false;
    try {
      checkLibrary();
      if (intent?.reset && (target !== undefined || intent.undoOf !== undefined)) {
        throw new WorkConflict("恢复默认的目标不匹配，请重新打开图表样式。");
      }
      const draft = withFigure(current, styleKey(target));
      if (!state.base) {
        if (current.source !== null || !target || intent?.undoOf !== undefined || state.copies?.files.some(file => file.source === current.id)) return false;
        // Preserve the in-page downloadable document even if the browser
        // rejects the marker before the first request can leave the machine.
        state = { ...state, templateDraft: current, dirty: true, dirtyBeforeCopy: false };
        const staticDraft = { ...draft, spec: asStaticChartTemplate(current.id, draft.spec) };
        show(staticDraft);
        forkChart(staticDraft);
        return true;
      }
      const src = source(state.base, current);
      const owner = ownedFigureUndo({
        workKey: src.id, libraryId: src.library, revision: src.version,
        value: current.appearance.figureStyle, confirmedUndo: state.confirmedUndo,
      });
      // A rollback may come from either the style dialog or toolbar. Pin it to
      // the original receipt even if another tab later restores identical paint.
      const undoOf = owner && styleKey(owner.before) === styleKey(target) ? owner.operationId : undefined;
      if (intent?.undoOf !== undefined && intent.undoOf !== undoOf) {
        throw new WorkConflict("上次应用的版本已变，请重新打开图表样式。");
      }
      const edit = stageFigure(src, current.appearance.figureStyle, target, undoOf);
      if (intent?.reset) resets.add(edit);
      startEdit(edit, draft);
      return true;
    } catch (error) { fail(error); return false; }
  }
  function setTheme(current: LibraryCard, target: Theme) {
    if (current.protectedBox || current.protectedInterval) return fail("受保护图表暂不支持通用样式覆盖，请保留原图。");
    if (pending || state.copying || current.appearance.theme === target) return;
    const draft = withTheme(current, target);
    if (!state.base?.version || state.dirty && !state.review) return save(draft);
    const prior = state.review;
    if (prior?.entry.field || (!prior && state.edits?.files.length)) {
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
    if (draft.protectedBox || draft.protectedInterval || (state.base && isProtectedChartWorkText(state.base.body.document))) {
      fail("受保护图表请用专用编辑入口。"); return false;
    }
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
  function reviewTemplate(file: CopyIntent, template?: LibraryCard) {
    if (pending || !template || !state.copies?.files.includes(file) || state.dirty) return;
    run(false, async () => {
      const draft = await templatePreview(file, template);
      checkLibrary();
      state = { rows: state.rows, copies: state.copies, templateDraft: template, dirtyBeforeCopy: false,
        copying: file, dirty: true, status: "failed", error: "已恢复模板样式到预览。尚未确认入库。" };
      show(draft);
    });
  }
  function forkChart(card?: LibraryCard, file?: CopyIntent) {
    if (card?.protectedBox || card?.protectedInterval || (state.base && isProtectedChartWorkText(state.base.body.document))) {
      return fail("不能通过普通副本去除受保护图表的来源绑定。");
    }
    if (pending || (!card && (!file || !state.copies?.files.includes(file) ||
        (state.dirty && state.copying?.operationId !== file.operationId)))) return;
    const prior = file ?? state.copying ?? state.copies?.files.find(f => f.source === card?.id);
    const base = state.base;
    // A fresh copy of a saved native chart is authorized in this binding.
    // Existing recovery markers retain their original reconciliation protocol.
    const beforeNewMarker = !prior && card && base && base.version > 0 && base.id === card.id &&
      !state.dirty && isNativeObservationSpec(card.spec) ? pinWorkDestination(library) : undefined;
    run(!!card, async () => {
      let view = state;
      const verify = () => {
        checkLibrary();
        if (view !== state || (card && base && card.id !== base.id)) throw new WorkConflict("图表已切换，请核对副本。");
      };
      const input = card && { source: card.id, version: base?.version ?? 0, document: serializeChartDocument(!prior && card.source === null ?
          { ...card, spec: asStaticChartTemplate(card.id, card.spec) } : card),
        templateStyle: state.templateDraft ? styleKey(card.appearance.figureStyle) : undefined };
      const saved = await chartCopy(library, prior, input, verify, intent => {
        change({ dirty: true, dirtyBeforeCopy: state.dirtyBeforeCopy ?? state.dirty, copying: intent, copies: pendingCopies(library) });
        view = state;
      }, beforeNewMarker);
      verify();
      // chartCopy has confirmed the exact operation, v1 document and active
      // head. Only that template transition may carry an in-page view across IDs.
      const staged = state.copying ?? prior;
      const origin = staged?.templateStyle && staged.source === state.templateDraft?.id &&
        staged.id === saved.id && saved.version === 1 ? staged.source : undefined;
      loaded(saved, undefined, state.rows, undefined, origin);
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
      if (state.templateDraft && state.copying?.operationId === file.operationId) {
        const template = state.templateDraft;
        reset();
        show(template);
      }
      change({ copying: undefined, dirty: state.dirtyBeforeCopy ?? state.dirty, dirtyBeforeCopy: undefined,
        copies: pendingCopies(library), status: "failed", error: "仅移除本机核对记录。副本是否已写入请在作品中心核对。" });
    });
  }
  function save(card: LibraryCard, fork = false) {
    if (card.protectedBox || card.protectedInterval || (state.base && isProtectedChartWorkText(state.base.body.document))) {
      return fail("受保护图表请用专用编辑入口。");
    }
    if (pending) return;
    if (fork) return forkChart(card);
    if (state.copying) return;
    const stillHere = pinWorkDestination(library);
    const changed = "工作库已切换，未发送本次保存。请在目标工作库重新选择。";
    if (!library || !stillHere()) return fail(changed);
    const copy = !state.base || card.id !== state.base.id;
    if (!copy && state.edits?.files.length) return fail("请先处理待核对的图表修改。此次修改未保存。");
    const id = copy ? (card.source === null ? "custom-" + crypto.randomUUID() : card.id) : card.id;
    const draft = { ...card, id, source: "工作库", needsDownload: false };
    const base: Item = copy ? { id, version: 0, body: { kind: "chart", id, document: "" } } : state.base!;
    const last = copy ? undefined : state.undo;
    state = { ...state, base, undo: last, dirty: true, edits: undefined, review: undefined };
    show(draft);
    run(true, async () => {
      // run() schedules this job in a microtask. Once dispatched, preserve the
      // original save/receipt semantics; never retry under the later binding.
      if (!stillHere()) throw new WorkConflict(changed);
      const result = await saveJoinedChange(base, serializeChartDocument(draft));
      loaded(result.after, result.before === result.after ? last : result.before.version ? result : undefined);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    });
  }
  function saveProtected(card: LibraryCard, document: ProtectedBoxDocument): Promise<boolean> {
    const base = state.base;
    if (pending || state.copying || !library || !base || !card.protectedBox ||
        card.id !== base.id || protectedChartWorkKind(base.body.document) !== "protected-box") return Promise.resolve(false);
    run(true, async () => {
      const after = await saveProtectedBoxEdit(base, document, library, () => state.base === base);
      loaded(after, after.version === base.version ? state.undo : { before: base, after });
    });
    return pending ?? Promise.resolve(false);
  }
  function saveProtectedInterval(card: LibraryCard, base: Item | undefined,
    document: ProtectedIntervalDocument): Promise<boolean> {
    if (pending || state.copying || !library || !base || state.base !== base || !state.protectedInterval ||
        !card.protectedInterval || card.id !== base.id) return Promise.resolve(false);
    run(true, async () => {
      const after = await saveProtectedIntervalEdit(base, document, library, () => state.base === base && !!state.protectedInterval);
      loaded(after, after.version === base.version ? state.undo : { before: base, after },
        undefined, undefined, undefined, library);
    });
    return pending ?? Promise.resolve(false);
  }
  function undo() {
    const last = state.undo;
    if (!last || state.dirty || state.edits?.files.length) return;
    if (state.base && protectedChartWorkKind(state.base.body.document) === "protected-interval") {
      const base = state.base;
      if (!state.protectedInterval || !library || protectedChartWorkKind(last.before.body.document) !== "protected-interval" ||
          base.id !== last.after.id || base.version !== last.after.version) return;
      run(true, async () => {
        const prior = readProtectedIntervalDocument(last.before.body.document);
        const after = await saveProtectedIntervalEdit(base, prior, library, () => state.base === base && !!state.protectedInterval);
        loaded(after, undefined, undefined, undefined, undefined, library);
      });
      return;
    }
    if (state.base && protectedChartWorkKind(state.base.body.document) === "protected-box") {
      const base = state.base;
      if (!library || protectedChartWorkKind(last.before.body.document) !== "protected-box" || base.id !== last.after.id ||
          base.version !== last.after.version) return;
      run(true, async () => {
        const after = await saveProtectedBoxEdit(base, readProtectedBoxDocument(last.before.body.document), library,
          () => state.base === base);
        loaded(after);
      });
      return;
    }
    if (state.confirmedUndo) {
      const owner = state.confirmedUndo;
      if (!state.base || state.base.id !== owner.workKey || state.base.version !== owner.version ||
          styleKey(cardOf(state.base).appearance.figureStyle) !== styleKey(owner.after)) return;
      setFigure(cardOf(state.base), owner.before, { undoOf: owner.operationId });
      return;
    }
    run(true, async () => {
      // Inverse against the acknowledged commit, not the stale editing base.
      const result = await saveJoinedChange(last.after, last.before.body.document);
      loaded(result.after);
    });
  }
  function reset() {
    setGalleryIntervalLink();
    state = { rows: state.rows, copies: state.copies, status: "template", error: "", dirty: false };
  }
  return {
    viewLibrary: () => library && joinedHeaders()["X-WildBench-Library"] === library ? library : undefined,
    read: () => state, refresh, save, saveProtected, saveProtectedInterval, abandonCopy, reviewTemplate, checkCopy: (file: CopyIntent) => forkChart(undefined, file), reset, undo, setTheme, setFigure, applyVisual, preview, reviewEdit, retryEdit, discardEdit,
    blocked: () => !!pending || state.dirty,
    pending: () => pending ? [pending] : [],
  };
}
