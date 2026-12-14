import { apiPrefix } from "../../../shared/import-api";
import { parseSnapshot, validId, workRoute, type WorkBoard, type WorkSnapshot, type WorkSummary } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import { request, WorkConflict } from "./work-client";

// File uploads keep their existing stage/commit protocol. A fresh board has
// neither a file nor a revision to return to; persist only its request identity.
const actions = ["blank", "preset", "duplicate", "draft-copy", "undo-copy", "archive", "pack", "center-create", "center-copy", "center-import"] as const;
type Action = typeof actions[number];
export type RankingCreateIntent = {
  library: string; action: Action; source: string; digest: string; updatedAt: string; id: string; operationId: string;
};
type Check = () => void;
type Finish = (saved: WorkSnapshot, rows: WorkSummary[]) => void | Promise<void>;
type Input = { source: unknown; make(id: string, updatedAt: string): WorkBoard };
const notice = "wildbench-ranking-create-change";
const key = (library: string, action: Action) => "wildbench.ranking-create.v1." + library + "." + action;
const changed = "工作库或单榜创建记录已变化，请回到原库核对。";
const storage = "无法核对单榜创建记录，请检查浏览器存储权限和可用空间。";
const mismatch = "新榜已变化、已回收或回执不符，请到作品中心核对，未另建。";
const different = "与待核对操作的来源、版本或内容不同，请先核对原操作。";
const absent = "未查到新榜。请用原操作和相同内容重试。";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const sha = /^[0-9a-f]{64}$/;

function read(library: string, action: Action): RankingCreateIntent | undefined {
  try {
    const raw = localStorage.getItem(key(library, action));
    if (raw === null) return;
    if (raw.length > 1024) throw new Error();
    const i: RankingCreateIntent = JSON.parse(raw);
    if (i.library === library && i.action === action && validId(i.id) &&
        uuid.test(action === "pack" && i.id.startsWith("pack-") ? i.id.slice(5) : i.id) &&
        validId(i.operationId) && uuid.test(i.operationId) && i.id !== i.operationId &&
        typeof i.source === "string" && sha.test(i.source) && typeof i.digest === "string" && sha.test(i.digest) &&
        new Date(i.updatedAt).toISOString() === i.updatedAt && Object.keys(i).length === 7 &&
        JSON.stringify(i) === raw) return i;
  } catch { /* A malformed marker never permits a fresh allocation. */ }
  throw new WorkConflict(storage);
}

export function rankingCreatePending(library: string) {
  if (!validId(library) || joinedHeaders()["X-WildBench-Library"] !== library) return [];
  return actions.flatMap(action => read(library, action) ?? []);
}

export function watchRankingCreates(notify: Check) {
  window.addEventListener("storage", notify);
  window.addEventListener(notice, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(notice, notify);
  };
}

async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

function signature(i: RankingCreateIntent, body: WorkBoard) {
  return digest([i.library, i.action, i.source, i.operationId, i.updatedAt, body]);
}

async function locked<T>(library: string, action: Action, prior: RankingCreateIntent | undefined, verify: Check,
    run: (check: Check, stage: (intent: RankingCreateIntent) => void) => Promise<T>) {
  if (!validId(library) || !actions.includes(action)) throw new WorkConflict(changed);
  if (!navigator.locks) throw new WorkConflict("此浏览器无法协调多标签页创建单榜。");
  const name = key(library, action);
  return navigator.locks.request(name, { ifAvailable: true }, async lock => {
    let expected = prior;
    function check() {
      verify();
      if (!lock || joinedHeaders()["X-WildBench-Library"] !== library ||
          JSON.stringify(read(library, action)) !== JSON.stringify(expected)) throw new WorkConflict(changed);
    }
    check();
    const result = await run(check, intent => {
      check();
      try { localStorage.setItem(name, JSON.stringify(intent)); } catch { throw new WorkConflict(storage); }
      expected = intent;
      check();
    });
    check();
    try {
      localStorage.removeItem(name);
      if (localStorage.getItem(name) !== null) throw new Error();
    } catch { throw new WorkConflict(storage); }
    return result;
  }).finally(() => {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(notice));
  });
}

async function inspect(intent: RankingCreateIntent, check: Check) {
  const url = apiPrefix + workRoute + "/" + intent.id;
  check();
  const response = await fetch(url, { headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(8000) });
  const value = await response.json();
  check();
  const absentId = response.status === 404 && value?.error === "NOT_FOUND";
  if (!response.ok && !absentId) throw new WorkConflict(mismatch);
  const { items } = await request<{ items: WorkSummary[] }>(workRoute);
  check();
  if (!Array.isArray(items) || items.some(row => !validId(row?.id))) throw new WorkConflict(mismatch);
  const matches = items.filter(row => row.id === intent.id);
  if (absentId && !matches.length) return null;
  if (absentId || matches.length !== 1 || matches[0].kind !== "ranking" ||
      matches[0].trashed !== false || matches[0].version !== 1) throw new WorkConflict(mismatch);
  const saved = parseSnapshot(value);
  if (saved.id !== intent.id || saved.version !== 1 || saved.body.updatedAt !== intent.updatedAt ||
      await signature(intent, saved.body) !== intent.digest) throw new WorkConflict(mismatch);
  // The receipt endpoint also verifies active membership. A matching body,
  // an old replay, or an already recycled revision is not proof on its own.
  check();
  const receipt = await fetch(url + "/receipt", { headers: { ...joinedHeaders(), "X-WildBench-Operation": intent.operationId },
    cache: "no-store", signal: AbortSignal.timeout(8000) });
  const proof = await receipt.json();
  check();
  if (!receipt.ok || proof?.version !== 1 || proof.acceptedVersion !== 1) throw new WorkConflict(mismatch);
  return { saved, rows: items };
}

function commit(library: string, action: Action, prior: RankingCreateIntent | undefined, input: Input | undefined,
    finish?: Finish, verify: Check = () => {}) {
  return locked(library, action, prior, verify, async (check, stage) => {
    if (!prior && !input) throw new WorkConflict(changed);
    const source = input ? await digest(input.source) : prior!.source;
    if (prior && prior.source !== source) throw new WorkConflict(different);
    const intent = prior ?? {
      library, action, source, digest: "", updatedAt: new Date().toISOString(),
      id: (action === "pack" ? "pack-" : "") + crypto.randomUUID(), operationId: crypto.randomUUID(),
    };
    let result = prior ? await inspect(intent, check) : null;
    if (!result) {
      if (!input) throw new WorkConflict(absent);
      const { id, operationId, updatedAt } = intent;
      const body = input.make(id, updatedAt);
      if (body.id !== id || body.updatedAt !== updatedAt) throw new WorkConflict(different);
      const hash = await signature(intent, body);
      if (prior && prior.digest !== hash) throw new WorkConflict(different);
      if (!prior) intent.digest = hash;
      check();
      if (action === "center-copy" || action === "duplicate") {
        const origin = input.source as { id: string; version: number };
        if (!validId(origin.id)) throw new WorkConflict(different);
        const row = await request<WorkSummary>(workRoute + "/" + origin.id + "/metadata");
        check();
        if (row?.id !== origin.id || row.kind !== "ranking" || row.version !== origin.version) throw new WorkConflict(different);
      }
      if (!prior) stage(intent);
      try { await request(workRoute + "/" + id, { body, baseVersion: 0, operationId }, "PUT", undefined, check); }
      catch (issue) {
        check();
        if (issue instanceof WorkConflict) throw issue;
      }
      result = await inspect(intent, check);
      if (!result) throw new WorkConflict(absent);
    }
    check();
    await finish?.(result.saved, result.rows);
    return result.saved;
  });
}

export function confirmRankingCreate(library: string, action: Action, source: unknown, make: Input["make"],
    finish?: Finish, verify?: Check) {
  return commit(library, action, read(library, action), { source, make }, finish, verify);
}

export function verifyRankingCreate(intent: RankingCreateIntent, finish?: Finish, verify?: Check) {
  return commit(intent.library, intent.action, intent, undefined, finish, verify);
}

export function dismissRankingCreate(intent: RankingCreateIntent) {
  return locked(intent.library, intent.action, intent, () => {}, async () => {});
}
