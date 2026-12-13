import type { Item } from "../../../shared/work-items";
import type { WorkSummary } from "../../../shared/work-library";
import { joinedDirectory, saveJoinedChange, type JoinedChange } from "../joined-item";
import { saveChartTheme } from "../joined-chart-theme";
import { joinedHeaders } from "../work-session-headers";
import { forgetTheme, readThemes, stageTheme, verifyTheme, withTheme, type ThemeEdit, type Theme } from "./theme-recovery";
import { workClient, WorkConflict } from "../studio/work-client";
import { warnUntilSaved } from "../use-unsaved-warning";
import { readChartDocument, serializeChartDocument } from "./chart-document";
import type { LibraryCard } from "./chart-library-session";

type Status = "template" | "loading" | "saving" | "saved" | "conflict" | "failed";
interface State {
  rows: Pick<WorkSummary, "id" | "title" | "version">[];
  status: Status;
  error: string;
  base?: Item;
  undo?: JoinedChange;
  dirty: boolean;
  themes?: ReturnType<typeof readThemes>;
  review?: ThemeEdit;
}

function cardOf(item: Item): LibraryCard {
  if (item.body.kind !== "chart" || item.id !== item.body.id || !(item.version > 0)) {
    throw new WorkConflict("工作库图表回执无效。");
  }
  return { id: item.id, source: "工作库", needsDownload: false, ...readChartDocument(item.body.document) };
}

// The work library remains the only source of cards. Browser recovery can
// supply only a pending theme enum for the explicitly selected existing ID.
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
  function loaded(base: Item, undo?: JoinedChange) {
    const card = cardOf(base);
    const rows = state.rows.filter(row => row.id !== base.id);
    rows.push({ id: base.id, title: card.spec.title, version: base.version });
    state = { rows, base, undo, themes: readThemes(source(base, card)), status: "saved", error: "", dirty: false };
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
  function refresh(id?: string) {
    run(false, async () => {
      const rows = (await joinedDirectory()).filter(row => row.kind === "chart" && !row.trashed);
      if (!id) {
        change({ rows, status: state.base ? "saved" : "template" });
        return;
      }
      const row = rows.find(item => item.id === id);
      if (!row) throw new WorkConflict("图表已移除，请在工作库核对后再读取。");
      const base = await workClient.read(id);
      if (base.id !== id || base.version < row.version) throw new WorkConflict("图表 ID 或版本不一致。");
      state = { ...state, rows };
      loaded(base, state.undo?.after.id === id ? state.undo : undefined);
    });
  }
  function checkFile(file: ThemeEdit) {
    if (!state.base || !state.themes?.files.includes(file) || (state.review && state.review !== file)) {
      throw new WorkConflict("当前待稿已变化，请重新读取原图。");
    }
    const base = state.base;
    const card = cardOf(base);
    const src = source(base, card);
    const op = file.entry.operation;
    if (src.id !== op.id || src.library !== op.library || src.kind !== file.entry.kind || src.version < op.baseVersion) {
      throw new WorkConflict("图卡皮肤与原图不符，未写入。");
    }
    return { base, card };
  }
  function preview(file: ThemeEdit) {
    return withTheme(checkFile(file).card, file.entry.target);
  }
  function fail(error: unknown) {
    change({ status: "failed", error: error instanceof Error ? error.message : String(error) });
  }
  function reviewTheme(file: ThemeEdit) {
    if (pending || state.dirty) return;
    try {
      const card = preview(file);
      verifyTheme(file);
      state = { ...state, dirty: true, review: file, status: "failed", error: "已恢复到预览，尚未写入。请核对后重试原图。" };
      show(card);
    } catch (error) { fail(error); }
  }
  function discardTheme(file: ThemeEdit) {
    if (pending) return;
    try {
      const { base } = checkFile(file);
      forgetTheme(file);
      loaded(base, state.undo);
      // The discarded intent may already have committed despite a lost receipt.
      refresh(base.id);
    } catch (error) { fail(error); }
  }
  function retryTheme(file: ThemeEdit) {
    if (pending || state.review !== file) return;
    run(true, async () => {
      const { base, card } = checkFile(file);
      verifyTheme(file);
      const { operation, original, target, attempted } = file.entry;
      const document = (theme: Theme) => serializeChartDocument(withTheme(card, theme));
      const start = { ...base, body: { ...base.body, document: document(original) } };
      const change = await saveChartTheme(start, document(target), operation, attempted && document(attempted));
      try { forgetTheme(file); } catch { /* A confirmed write stays confirmed; retain replaced records. */ }
      loaded(change.after, change.before === change.after ? state.undo : change);
    });
  }
  function setTheme(current: LibraryCard, target: Theme) {
    if (pending || current.appearance.theme === target) return;
    const draft = withTheme(current, target);
    if (!state.base?.version || state.dirty && !state.review) return save(draft);
    const prior = state.review;
    if (!prior && state.themes?.files.length) {
      return fail("请先恢复或处理待核对的图卡皮肤。此次选择未保存。");
    }
    try {
      const src = source(state.base, current);
      const edit = stageTheme(src, current.appearance.theme, target, prior);
      const themes = readThemes(src);
      themes.files = [edit, ...themes.files.filter(f => f.entry.operation.operationId !== edit.entry.operation.operationId)];
      state = { ...state, dirty: true, themes, review: edit };
      show({ ...draft, needsDownload: false });
      retryTheme(edit);
    } catch (error) { fail(error); }
  }
  function save(card: LibraryCard, fork = false) {
    if (pending) return;
    const copy = fork || !state.base || card.id !== state.base.id;
    if (!copy && state.themes?.files.length) return fail("请先处理待核对的图卡皮肤。此次修改未保存。");
    const id = copy ? (fork || card.source === null ? "custom-" + crypto.randomUUID() : card.id) : card.id;
    const draft = { ...card, id, source: "工作库", needsDownload: false };
    const base: Item = copy ? { id, version: 0, body: { kind: "chart", id, document: "" } } : state.base!;
    const last = copy ? undefined : state.undo;
    state = { ...state, base, undo: last, dirty: true, themes: undefined, review: undefined };
    show(draft);
    run(true, async () => {
      const result = await saveJoinedChange(base, serializeChartDocument(draft));
      loaded(result.after, result.before === result.after ? last : result.before.version ? result : undefined);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    });
  }
  function undo() {
    const last = state.undo;
    if (!last || state.dirty || state.themes?.files.length) return;
    run(true, async () => {
      // Inverse against the acknowledged commit, not the stale editing base.
      const result = await saveJoinedChange(last.after, last.before.body.document);
      loaded(result.after);
    });
  }
  function reset() {
    state = { rows: state.rows, status: "template", error: "", dirty: false };
  }
  return {
    read: () => state, refresh, save, reset, undo, setTheme, preview, reviewTheme, retryTheme, discardTheme,
    blocked: () => !!pending || state.dirty,
    pending: () => pending ? [pending] : [],
  };
}
