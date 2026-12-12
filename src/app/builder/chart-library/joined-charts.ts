import type { Item } from "../../../shared/work-items";
import type { WorkSummary } from "../../../shared/work-library";
import { joinedDirectory, saveJoinedChange, type JoinedChange } from "../joined-item";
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
}

function cardOf(item: Item): LibraryCard {
  if (item.body.kind !== "chart" || item.id !== item.body.id || !(item.version > 0)) {
    throw new WorkConflict("工作库图表回执无效。");
  }
  return { id: item.id, source: "工作库", needsDownload: false, ...readChartDocument(item.body.document) };
}

// This store only ever lives inside a joined session. It has no localStorage
// or sessionStorage fallback; a failed write stays visible as a draft.
export function joinedCharts(show: (card: LibraryCard) => void, notify: () => void) {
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
    state = { rows, base, undo, status: "saved", error: "", dirty: false };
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
  function save(card: LibraryCard, fork = false) {
    if (pending) return;
    const copy = fork || !state.base || card.id !== state.base.id;
    const id = copy ? (fork || card.source === null ? "custom-" + crypto.randomUUID() : card.id) : card.id;
    const draft = { ...card, id, source: "工作库", needsDownload: false };
    const base: Item = copy ? { id, version: 0, body: { kind: "chart", id, document: "" } } : state.base!;
    const last = copy ? undefined : state.undo;
    state = { ...state, base, undo: last, dirty: true };
    show(draft);
    run(true, async () => {
      const result = await saveJoinedChange(base, serializeChartDocument(draft));
      loaded(result.after, result.before === result.after ? last : result.before.version ? result : undefined);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    });
  }
  function undo() {
    const last = state.undo;
    if (!last || state.dirty) return;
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
    read: () => state, refresh, save, reset, undo,
    blocked: () => !!pending || state.dirty,
    pending: () => pending ? [pending] : [],
  };
}
