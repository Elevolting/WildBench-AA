import { readDocumentJson, sameDocumentValue } from "../../../../shared/document-json";
import { readDataset, type RankingDataset } from "../../../../shared/ranking";
import { validId, type WorkSnapshot } from "../../../../shared/work-library";
import { joinedHeaders } from "../../work-session-headers";
import type { LeaderboardStorage } from "../../leaderboard-storage";
import type { RankingOperation, SampleLibrary } from "../sample-library";
import type { StudioRankingDraft } from "./studio-ranking-session";

// Only scalar data edits and their original measurement fields. Do not cache a board, artwork,
// a workspace path, user profile or the surrounding catalog. Never read keys before opt-in.
type Change = { row?: string; field: string; before?: unknown; after?: unknown; attempted?: { value?: unknown } };
type Entry = { operation: RankingOperation; changes: Change[]; context: string };
export type Recovery = { operation: RankingOperation; raw?: string; issue?: string; attempted?: RankingDataset };
const header = new Set(["title", "metric", "source", "costLabel", "sortDirection"]);
const fields = new Set(["name", "provider", "score", "cost", "hidden", "publicApi", "featured", "ci", "votes",
  "originalMeasurement", "originalIdentity", "customColor", "endpoint", "serviceTier", "taskMinutes"]);
const storageError = "无法在此浏览器保全，请先下载未保存稿再离开。";
const unsupported = "此修改不属于可暂存的小稿，请先下载未保存稿再离开。";
const corrupt = "暂存记录损坏或与当前作品不符，无法保证恢复。未写入工作库。";
const limit = 65536;
const unsafeText = /(?:file:|"[a-z]:[\\/]|"(?:\/[^/\s]+\/|\\\\)|data:image\/|Bearer |[?&](?:key|token|signature)=)/i;
const operationUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function prefix(library: string, id: string) { return "wildbench.studio-edit.v1." + library + "." + id + "."; }
function key(op: RankingOperation) { return prefix(op.library, op.id) + op.operationId; }

export function joinedBoard(storage: LeaderboardStorage, id: string) {
  const store = storage as Partial<SampleLibrary>;
  const library = store.identity?.id;
  const current = library && store.snapshot?.();
  return library && current && current.id === id ? { library, current } : undefined;
}

// A synchronous corruption check, not an authorization mechanism. Old records cannot
// furnish a PUT: only Studio's ordinary edit/merge + current library version check can.
function fingerprint(value: string) {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) result = Math.imul(result ^ value.charCodeAt(i), 16777619);
  return (result >>> 0).toString(16);
}
function context(dataset: RankingDataset, changes: readonly Change[]) {
  const cells = new Set(changes.map(change => change.row));
  const scores = changes.some(c => !c.row && c.field === "metric");
  const costs = changes.some(c => !c.row && c.field === "costLabel");
  const units = scores || costs || changes.some(c => c.row);
  // A heading edit must not relabel measurements changed since the original draft.
  // Fingerprint the affected column, not the board, and ignore display order.
  const rows = units ? dataset.models.filter(row => cells.has(row.rowId) ||
    (scores && row.score !== null) || (costs && row.cost !== null))
    .sort((a, b) => a.rowId! < b.rowId! ? -1 : a.rowId === b.rowId ? 0 : 1)
    .map(row => [row.rowId, cells.has(row.rowId) ? [row.name, row.provider, row.endpoint, row.serviceTier] : null,
      scores ? row.score : null, costs ? row.cost : null]) : [];
  return fingerprint(JSON.stringify(units ? [dataset.metric, dataset.costLabel, dataset.sourceUrl, rows] : []));
}
function changesFor(draft: StudioRankingDraft) {
  const a = draft.base, b = draft.dataset, changes: Change[] = [];
  if (draft.colors || a.models.length !== b.models.length) throw new Error(unsupported);
  function diff<T extends object>(before: T, after: T, row?: string) {
    if (before === after) return;
    for (const k of Object.keys({ ...before, ...after }) as (keyof T & string)[]) {
      if (!row && k === "models") continue;
      if (sameDocumentValue(before[k], after[k])) continue;
      if (!(row ? fields : header).has(k)) throw new Error(unsupported);
      changes.push({ row, field: k, before: before[k], after: after[k] });
    }
  }
  diff(a, b);
  if (a.models !== b.models) a.models.forEach((row, i) => {
    if (!row.rowId || b.models[i].rowId !== row.rowId) throw new Error(unsupported);
    diff(row, b.models[i], row.rowId);
  });
  return changes;
}

export function forgetRecovery(item?: Recovery) {
  if (!item?.raw) return;
  try {
    const name = key(item.operation);
    if (localStorage.getItem(name) === item.raw) localStorage.removeItem(name);
  } catch { /* Never turn a confirmed SQLite write into a failed one. */ }
}

// A second edit can cancel the first one locally while the server has already committed it.
// Keep the ambiguous intermediate cells, not the full sheet or a chain of stored drafts.
function includeAttempt(draft: StudioRankingDraft, changes: Change[], attempted: RankingDataset) {
  const previous = changesFor({ ...draft, dataset: attempted });
  for (const cell of previous) {
    const match = changes.find(c => c.row === cell.row && c.field === cell.field);
    const change = match ?? { ...cell, after: cell.before };
    change.attempted = { value: cell.after };
    if (!match) changes.push(change);
  }
}

// Reconstruct the true editing baseline only after the library has identified the first
// command. A third party writing the same value is not proof that this editor wrote it.
export function resolveSecondEdit(draft: StudioRankingDraft, current: RankingDataset, accepted?: boolean): StudioRankingDraft {
  if (!draft.recovery?.operation.previous) return draft;
  const attempted = draft.recovery.attempted;
  if (!attempted || accepted === undefined) throw new Error("未能核对上一次保存，请保留本次输入并重试。");
  const base = accepted ? attempted : draft.base;
  // A → B → A (unconfirmed B) and A → B → B (confirmed B) can both be empty
  // relative to their true base. A competing C must not silently replace either intent.
  const cells = changesFor({ ...draft, dataset: attempted });
  const value = (dataset: RankingDataset, change: Change) => {
    const row = change.row === undefined ? dataset : dataset.models.find(model => model.rowId === change.row);
    if (!row) throw new Error("原模型行已变化，请保留本次输入并核对原榜。");
    return Reflect.get(row, change.field);
  };
  for (const cell of cells) {
    const original = value(base, cell);
    if (sameDocumentValue(original, value(draft.dataset, cell)) && !sameDocumentValue(original, value(current, cell))) {
      throw new Error("该字段已在另一个标签页修改，本次输入已保留，未覆盖工作库。");
    }
  }
  let dataset = draft.dataset;
  if (!accepted && dataset.models !== base.models) {
    // preserveMeasurement can add the original measurement on the first keystroke.
    // A cancelled, uncommitted value must not leave just that generated field behind.
    const models = dataset.models.map((row, i) => {
      const original = base.models[i];
      if (!original || original.originalMeasurement || !row.originalMeasurement ||
          !sameDocumentValue(attempted.models[i]?.originalMeasurement, row.originalMeasurement) ||
          !sameDocumentValue(original, { ...row, originalMeasurement: undefined })) return row;
      return original;
    });
    dataset = { ...dataset, models };
  }
  return { ...draft, base, dataset, steps: [{ before: base, after: dataset }] };
}

export function keepRecovery(storage: LeaderboardStorage, draft: StudioRankingDraft, replaced?: Recovery,
    pending?: StudioRankingDraft): Recovery | undefined {
  const joined = joinedBoard(storage, draft.boardId);
  if (!joined) return;
  const operation: RankingOperation = { library: joined.library, id: draft.boardId, baseVersion: joined.current.version,
    operationId: crypto.randomUUID(), updatedAt: new Date().toISOString() };
  const first = pending?.recovery;
  const attempted = first?.attempted ?? (first ? pending?.dataset : undefined);
  if (first && attempted) {
    const prior = first.operation.previous ?? first.operation;
    operation.previous = { operationId: prior.operationId, baseVersion: prior.baseVersion };
  }
  try {
    const changes = changesFor(draft);
    if (attempted) includeAttempt(draft, changes, attempted);
    if (!changes.length) { forgetRecovery(replaced); return; }
    const item: Entry = { operation, changes, context: context(draft.base, changes) };
    const text = JSON.stringify(item);
    const raw = JSON.stringify([fingerprint(text), text]);
    if (raw.length > limit || unsafeText.test(text)) throw new Error(unsupported);
    const name = key(operation);
    if (localStorage.getItem(name) !== null) throw new Error(storageError);
    localStorage.setItem(name, raw);
    if (localStorage.getItem(name) !== raw) throw new Error(storageError);
    // Supersede only this editor's exact earlier draft, never another tab's key.
    forgetRecovery(replaced);
    return { operation, raw, attempted };
  } catch (error) {
    return { operation, attempted, issue: error instanceof Error && error.message === unsupported ? unsupported : storageError };
  }
}

export function pendingEdits(storage: LeaderboardStorage, id: string) {
  const joined = joinedBoard(storage, id);
  const found: Recovery[] = [];
  let warning = "";
  if (joined) try {
    const namespace = prefix(joined.library, id);
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith(namespace)) continue;
      const raw = localStorage.getItem(name);
      try {
        const entry = decode(raw, joined.library, joined.current);
        if (!raw || key(entry.operation) !== name) throw new Error(corrupt);
        found.push({ raw, operation: entry.operation });
      } catch { warning = corrupt; }
    }
  } catch { warning = "此浏览器无法读取暂存；如保存失败，请先下载未保存稿再离开。"; }
  return { found, warning };
}

function decode(raw: string | null, library: string, current: WorkSnapshot): Entry {
  if (!raw || raw.length > limit) throw new Error(corrupt);
  const pair = readDocumentJson(raw);
  if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[1] !== "string" || pair[0] !== fingerprint(pair[1])) throw new Error(corrupt);
  const entry = JSON.parse(pair[1]) as Entry;
  const op = entry.operation;
  if (op.library !== library || op.id !== current.id || !validId(op.operationId) || !operationUuid.test(op.operationId) || !Number.isSafeInteger(op.baseVersion) ||
      op.baseVersion < 1 || op.baseVersion > current.version || typeof op.updatedAt !== "string" || !Number.isFinite(Date.parse(op.updatedAt)) ||
      !Array.isArray(entry.changes) || !entry.changes.length || typeof entry.context !== "string") throw new Error(corrupt);
  if (op.previous && (!validId(op.previous.operationId) || op.previous.operationId === op.operationId ||
      !Number.isSafeInteger(op.previous.baseVersion) || op.previous.baseVersion < 1 ||
      op.previous.baseVersion > op.baseVersion || !entry.changes.some(c => c.attempted))) throw new Error(corrupt);
  return entry;
}

export function openRecovery(storage: LeaderboardStorage, id: string, item: Recovery): StudioRankingDraft {
  const joined = joinedBoard(storage, id);
  if (!joined || item.operation.library !== joined.library || item.operation.id !== id || !item.raw ||
      localStorage.getItem(key(item.operation)) !== item.raw) throw new Error("暂存已变化，请重新加载后核对。");
  const board = joined.current.body;
  const { changes, context: expected } = decode(item.raw, joined.library, joined.current);
  function patched(side: "before" | "after" | "attempted") {
    const next = { ...board.dataset, models: board.dataset.models.map(model => ({ ...model })) };
    for (const patch of changes) {
      const { row, field } = patch;
      const target = row === undefined ? next : next.models.find(model => model.rowId === row);
      if (!target || !(row === undefined ? header : fields).has(field)) throw new Error(corrupt);
      const value = side === "attempted" ? (patch.attempted ? patch.attempted.value : patch.before) : patch[side];
      if (value === undefined) Reflect.deleteProperty(target, field);
      else Reflect.set(target, field, value);
    }
    readDataset(JSON.stringify(next));
    return next;
  }
  const base = patched("before"), dataset = patched("after");
  if (context(base, changes) !== expected) throw new Error("模型身份、指标、计费单位或对应数值已变化。未写入，请先核对原榜。");
  const recovery = item.operation.previous ? { ...item, attempted: patched("attempted") } : item;
  return { boardId: id, originalBoard: board, base, dataset, steps: [{ before: base, after: dataset }], recovery };
}

// A rejected restore (e.g. the metric changed) must never copy today's units,
// rows or labels into an old delta. Validate each field in isolation, using the
// ordinary domain parser for scalar ranges without requiring the old row to exist.
function onlyKeys(value: unknown, allowed: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(k => !allowed.includes(k))) throw new Error(corrupt);
}

function excerptValue(cell: Change, value: unknown): unknown {
  const { field, row } = cell;
  const measurement = { score: 0, cost: null, source: "-", sourceUrl: "#" };
  const sample = { name: "-", provider: "-", score: 0, cost: null, publicApi: null,
    ...(field === "originalIdentity" ? { originalMeasurement: measurement } : {}) };
  const sheet = { title: "-", metric: "-", source: "-", sourceUrl: "#" };
  readDataset(JSON.stringify(row === undefined
    ? { ...sheet, [field]: value, models: [] }
    : { ...sheet, models: [{ ...sample, [field]: value }] }));
  if (field === "originalIdentity" && value !== undefined) {
    onlyKeys(value, ["name", "provider", "endpoint", "serviceTier"]);
  }
  if (field === "originalMeasurement" && value !== undefined) {
    const numeric = ["score", "cost", "ci", "votes", "estimate", "low", "high"];
    onlyKeys(value, [...numeric, "source", "sourceUrl"]);
    // The generated measurement can contain a URL outside the edited field.
    return Object.fromEntries(Object.entries(value as object).filter(([name]) => numeric.includes(name)));
  }
  return value;
}

function checkedExcerpt(storage: LeaderboardStorage, id: string, item: Recovery) {
  const joined = joinedBoard(storage, id);
  const { operation, raw } = item;
  if (!joined || joined.library !== joinedHeaders()["X-WildBench-Library"] || joined.library !== operation.library ||
      !validId(id) || operation.id !== id || joined.current.body.id !== id || !Number.isSafeInteger(joined.current.version) ||
      !raw || localStorage.getItem(key(operation)) !== raw) throw new Error(corrupt);

  const entry = decode(raw, joined.library, joined.current);
  const op = entry.operation;
  const text = JSON.stringify(entry);
  // Only bytes our writer could have produced. Reject duplicate keys, malformed
  // timestamps, extra properties and records selected under another command.
  if (JSON.stringify([fingerprint(text), text]) !== raw || !sameDocumentValue(op, operation) ||
      new Date(op.updatedAt).toISOString() !== op.updatedAt || !/^[0-9a-f]{1,8}$/.test(entry.context) ||
      unsafeText.test(text)) throw new Error(corrupt);
  onlyKeys(entry, ["operation", "changes", "context"]);
  onlyKeys(op, ["id", "library", "operationId", "baseVersion", "updatedAt", "previous"]);
  if (op.previous !== undefined) {
    onlyKeys(op.previous, ["operationId", "baseVersion"]);
    if (!operationUuid.test(op.previous.operationId)) throw new Error(corrupt);
  }

  const seen = new Set<string>();
  const changes = entry.changes.map(cell => {
    onlyKeys(cell, ["field", "row", "before", "after", "attempted"]);
    const { row, field, attempted } = cell;
    const name = JSON.stringify([row, field]);
    if (!(row === undefined ? header : fields).has(field) || seen.has(name) ||
        (row !== undefined && (typeof row !== "string" || !row.trim() || row.length > 80)) ||
        (!attempted && sameDocumentValue(cell.before, cell.after))) throw new Error(corrupt);
    seen.add(name);
    if (attempted !== undefined) {
      onlyKeys(attempted, ["value"]);
      if (!op.previous || sameDocumentValue(cell.before, attempted.value)) throw new Error(corrupt);
    }
    return { row, field, before: excerptValue(cell, cell.before), after: excerptValue(cell, cell.after),
      ...(attempted ? { attempted: { value: excerptValue(cell, attempted.value) } } : {}) };
  });
  // Catch paths embedded in labels as well as the writer's leading-path guard.
  if (/(?:[a-z]:\\|\\\\|(?:^|[\s"（(])\/[^/\s]+\/)/i.test(JSON.stringify(changes))) throw new Error(corrupt);
  return { format: "wildbench.studio-edit-excerpt", version: 1,
    notice: "仅供人工核对的本地修改摘录，不是可导入的榜单。未记录的原指标及单位无法推断。原始测量仅列数值。缺少属性表示未设置，null 表示缺测或未知，0 是有效值。attempted 为曾尝试的修改，不证明已保存。",
    workId: op.id, baseVersion: op.baseVersion, updatedAt: op.updatedAt, hasPreviousAttempt: !!op.previous, changes };
}

export function readRecoveryExcerpt(storage: LeaderboardStorage, id: string, item: Recovery) {
  try { return checkedExcerpt(storage, id, item); }
  catch { throw new Error("暂存已变化、损坏或无法核实，请重新加载原库和榜单后核对。"); }
}

export function discardPendingRecovery(storage: LeaderboardStorage, id: string, item: Recovery) {
  readRecoveryExcerpt(storage, id, item);
  // localStorage has no cross-tab transaction. Our writer never updates a key
  // in place. Recheck its exact bytes immediately before removal and verify it.
  const name = key(item.operation);
  try {
    if (localStorage.getItem(name) !== item.raw) throw new Error(corrupt);
    localStorage.removeItem(name);
    if (localStorage.getItem(name) !== null) throw new Error(corrupt);
  } catch { throw new Error("无法确认是否已清除此条暂存，请重新加载后核对。"); }
}
