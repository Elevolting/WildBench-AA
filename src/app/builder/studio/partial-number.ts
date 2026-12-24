import { fingerprint } from "../../../shared/draft-integrity";
import { validId } from "../../../shared/work-library";
import { validScoreRow } from "../../../shared/ranking-score-context";
import { joinedHeaders } from "../work-session-headers";

// A local fragment is inert text, never a pending operation or a PUT payload.
// Scope keys and cell coordinates are stable IDs, not titles, positions or user paths.
export type PartialScope = { library: string; kind: "ranking" | "matrix"; id: string; version: number };
export type PartialCellRef = PartialScope & { row: string; field: string; initial: number | null };
type Entry = PartialCellRef & { text: string; token: string; owner: string; at: number; rev: number };
export type NumberPartial = Entry & { raw: string; expired: boolean };
type Result = { item?: NumberPartial; issue?: string };
type ClaimGuard = { current: () => boolean; check?: () => Promise<string | undefined> };

const prefix = "wildbench.partial-number.v1.";
const maxEntries = 64;
const age = 7 * 86400000;
const changed = "数字片段已变更或不属于当前目标，请重新核对。";
const corrupt = "部分数字片段无法校验，已保留原记录，未写入工作库。";
const offline = "无法确认浏览器已保全此片段，离开前请自行复制。";
const readOnly = "无法取得此浏览器的片段保护锁。已有片段仅供复制，新输入只留在本页。";
const busy = "此片段仍由另一个页面使用。请在原页处理，或关闭原页后重试。";
const cleanup = "无法确认已清除该片段，请重新核对后重试。";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const key = (x: PartialScope) => prefix + x.library + "." + x.kind + "." + x.id + ".";
const slot = (x: Entry) => key(x) + x.token;
const lockName = (id: string) => prefix + "owner." + id;
const expired = (at: number) => at > Date.now() + 300000 || Date.now() - at >= age;

// Fresh per document, never cloned through sessionStorage. Publish no record
// until the owner actually holds the lock. The browser releases it on exit.
let owner = "";
let opening: Promise<boolean> | undefined;
let unavailable = false;
export function startPartialOwner(): Promise<boolean> {
  return opening ??= new Promise<boolean>(resolve => {
    const fail = () => { unavailable = true; owner = ""; resolve(false); };
    try {
      const id = crypto.randomUUID();
      void navigator.locks.request(lockName(id), { ifAvailable: true }, lock => {
        if (!lock) return fail();
        owner = id;
        resolve(true);
        return new Promise<never>(() => { /* document lifetime */ });
      }).catch(fail);
    } catch { fail(); }
  });
}

function bound(scope: PartialScope) {
  return validId(scope.library) && validId(scope.id) && (scope.kind === "ranking" || scope.kind === "matrix") &&
    Number.isSafeInteger(scope.version) && scope.version > 0 &&
    joinedHeaders()["X-WildBench-Library"] === scope.library;
}

function valid(x: Entry) {
  return bound(x) && (x.kind === "ranking" ? validScoreRow(x.row) && (x.field === "score" || x.field === "cost")
    : validId(x.row) && validId(x.field)) && (x.initial === null || Number.isFinite(x.initial)) &&
    typeof x.text === "string" && x.text.length <= 128 &&
    /^(?:US[$＄])?[0-9０-９eEＥｅ+＋−－.,．，%％$＄£￡€¥￥ \u00a0\u3000-]*$/iu.test(x.text) &&
    typeof x.token === "string" && uuid.test(x.token) && typeof x.owner === "string" && uuid.test(x.owner) &&
    Number.isSafeInteger(x.at) && x.at > 0 && Number.isSafeInteger(x.rev) && x.rev > 0;
}

function encode({ library, kind, id, version, row, field, initial, text, token, owner, at, rev }: Entry) {
  // Explicit allowlist: callers may pass editor objects with other fields.
  const data = { library, kind, id, version, row, field, initial, text, token, owner, at, rev };
  return JSON.stringify([data, fingerprint(JSON.stringify(data))]);
}

function stored(item: NumberPartial) {
  return valid(item) && encode(item) === item.raw && localStorage.getItem(slot(item)) === item.raw;
}

function write(entry: Entry): NumberPartial {
  const raw = encode(entry);
  localStorage.setItem(slot(entry), raw);
  if (localStorage.getItem(slot(entry)) !== raw) throw new Error(offline);
  return { ...entry, raw, expired: expired(entry.at) };
}

export function readPartials(scope: PartialScope) {
  const items: NumberPartial[] = [];
  let issue: string | undefined;
  if (!bound(scope)) return { items, issue };
  try {
    const start = key(scope);
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith(start)) continue;
      if (items.length >= maxEntries) { issue = "数字片段较多，处理后请重新查看。"; break; }
      const raw = localStorage.getItem(name);
      try {
        if (!raw || raw.length > 1024) throw new Error(corrupt);
        const [data] = JSON.parse(raw) as [Entry];
        if (!valid(data) || name !== slot(data) || raw !== encode(data)) throw new Error(corrupt);
        items.push({ ...data, raw, expired: expired(data.at) });
      } catch { issue = corrupt; }
    }
    if (unavailable || !navigator.locks) issue = readOnly;
  } catch { issue = offline; }
  return { items: items.sort((a, b) => b.at - a.at), issue };
}

// Explicit action only. A second claimant either misses the exclusive lock
// or sees a different raw owner under it. Never implicitly adopt by cell ID.
export async function preparePartial(item: NumberPartial, guard: ClaimGuard): Promise<Result> {
  try {
    if (!bound(item)) return { issue: changed };
    if (!await startPartialOwner() || !owner) return { issue: readOnly };
    const current = () => stored(item) && guard.current();
    if (!current()) return { issue: changed };
    const claim = async (): Promise<Result> => {
      if (!current()) return { issue: changed };
      // A recovery rechecks the active head while this owner is reserved.
      // Explicit discard stays local, even for expired or old-version text.
      if (guard.check) {
        if (expired(item.at)) return { issue: changed };
        let issue: string | undefined;
        try { issue = await guard.check(); }
        catch { return { issue: "无法核对工作库，未恢复。请先复制片段再重试。" }; }
        if (issue) return { issue };
        if (!current() || expired(item.at)) return { issue: changed };
      }
      return { item: item.owner === owner ? item : write({ ...item, owner }) };
    };
    if (item.owner === owner) return await claim();
    return await navigator.locks.request(lockName(item.owner), { ifAvailable: true }, lock =>
      lock ? claim() : { issue: busy });
  } catch { return { issue: offline }; }
}

export function verifyPartial(cell: PartialCellRef, item: NumberPartial): string | undefined {
  try {
    if (!bound(cell) || key(cell) !== key(item) || item.version !== cell.version ||
        item.row !== cell.row || item.field !== cell.field || item.initial !== cell.initial || !stored(item)) return changed;
    if (expired(item.at)) return "该片段已超过保留期，仅供复制核对。";
    if (!owner || owner !== item.owner) return busy;
  } catch { return offline; }
}

// Once explicitly discarded or handed off to the ordinary save path, remove
// only the exact token and revision. An old revision may be discarded but never applied.
export function dropPartial(scope: PartialScope, item: NumberPartial): string | undefined {
  try {
    if (!bound(scope) || key(scope) !== key(item) || !stored(item)) return changed;
    if (!owner || owner !== item.owner) return busy;
    const name = slot(item);
    localStorage.removeItem(name);
    if (localStorage.getItem(name) !== null) return cleanup;
  } catch { return cleanup; }
}

export function keepPartial(cell: PartialCellRef, text: string, previous?: NumberPartial): Result {
  try {
    if (!bound(cell)) return { issue: changed };
    if (!owner) return { issue: readOnly };
    const { library, kind, id, version, row, field, initial } = cell;
    // A keystroke is one replacement, not add-then-delete. The monotonic
    // revision protects A → B → A in the same millisecond from an old callback.
    const next = { library, kind, id, version, row, field, initial, text,
      token: previous?.token ?? crypto.randomUUID(), owner, at: Date.now(), rev: (previous?.rev ?? 0) + 1 };
    if (!valid(next) || encode(next).length > 1024) return { issue: "仅能暂存简短数字。此输入只留在本页，请自行复制。" };
    if (previous) {
      const issue = verifyPartial(cell, previous);
      if (issue) return { issue };
    } else {
      if (localStorage.getItem(slot(next)) !== null) return { issue: offline };
      let count = 0;
      for (let i = 0; i < localStorage.length; i++) {
        if (localStorage.key(i)?.startsWith(prefix) && ++count >= maxEntries) {
          return { issue: "数字片段已满，未清除旧稿。本次输入只留在本页，请自行复制。" };
        }
      }
    }
    return { item: write(next) };
  } catch { return { issue: offline }; }
}
