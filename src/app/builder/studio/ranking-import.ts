import { apiPrefix } from "../../../shared/import-api";
import type { RankingProject } from "../../../shared/ranking";
import { assignLegacyRowIds, createRankingProject, type StoredLeaderboard } from "../leaderboard-store";
import { joinedHeaders, pinWorkVisit } from "../work-session-headers";
import { chunkSize, stagePayload } from "./stage-upload";

// Scoped to this origin, browser profile and verified workspace-id. No file name,
// paths, board content, images or row text are kept in browser storage.
export interface ImportIntent {
  library: string; source: string; id: string; operationId: string; updatedAt: string;
  digest: string; originalSize: number; size: number; chunks: string[]; submitted: boolean;
}
export interface RankingImport { intent: ImportIntent; request: string }
export interface PendingImport { intent: ImportIntent; verified: number; unavailable?: boolean; ready?: RankingImport }
const namespace = (library: string) => "wildbench.ranking-import.v1." + library + ".";
const key = (item: ImportIntent) => namespace(item.library) + item.source;
const sha = /^[0-9a-f]{64}$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const changed = "导入记录已变化，请核对当前工作库与作品中心，未另建副本。";
const storageError = "无法保存或核对导入记录。请检查浏览器存储权限和可用空间，保留原文件。";
const notice = "wildbench-import-change";

async function digest(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const result = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(result), n => n.toString(16).padStart(2, "0")).join("");
}

function get(library: string, source: string) {
  try {
    const raw = localStorage.getItem(namespace(library) + source);
    if (raw === null) return null;
    const item = JSON.parse(raw) as ImportIntent;
    if (item.library === library && item.source === source && sha.test(source) && sha.test(item.digest) &&
        uuid.test(item.id) && uuid.test(item.operationId) && typeof item.submitted === "boolean" &&
        new Date(item.updatedAt).toISOString() === item.updatedAt && Number.isSafeInteger(item.size) &&
        Number.isSafeInteger(item.originalSize) && item.originalSize > 0 && item.size > 0 && item.size <= 32 * 1024 * 1024 && Array.isArray(item.chunks) &&
        item.chunks.length === (item.size > chunkSize ? Math.ceil(item.size / chunkSize) : 0) &&
        item.chunks.every(hash => sha.test(hash))) return item;
  } catch (issue) { throw new Error(storageError, { cause: issue }); }
  throw new Error(storageError);
}

function persist(item: ImportIntent, remove = false) {
  try {
    const raw = remove ? null : JSON.stringify(item);
    if (raw === null) localStorage.removeItem(key(item));
    else localStorage.setItem(key(item), raw);
    if (localStorage.getItem(key(item)) !== raw) throw new Error(storageError);
  } catch (issue) { throw new Error(storageError, { cause: issue }); }
  window.dispatchEvent(new Event(notice));
}

function checkLibrary(library: string) {
  if (!library || joinedHeaders()["X-WildBench-Library"] !== library) throw new Error(changed);
  if (!navigator.locks) throw new Error("此浏览器无法协调多标签页导入。请使用支持 Web Locks 的本机浏览器。");
}

export function watchImports(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener(notice, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(notice, refresh);
  };
}

export async function pendingImports(library: string, invalid?: () => void): Promise<PendingImport[]> {
  checkLibrary(library);
  const check = pinWorkVisit(library);
  const prefix = namespace(library);
  const items: ImportIntent[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i);
    if (!name?.startsWith(prefix)) continue;
    try {
      const item = get(library, name.slice(prefix.length));
      if (item) items.push(item);
    } catch (error) {
      // A single corrupted marker must not prevent a sibling from being
      // inspected. Never infer a new ID or delete the malformed marker.
      if (!invalid) throw error;
      invalid();
    }
  }
  const result: PendingImport[] = [];
  for (const intent of items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    const { chunks, digest, size } = intent;
    const row: PendingImport = { intent, verified: 0 };
    result.push(row);
    // Receipt recovery must not depend on disposable staging data.
    if (intent.submitted) row.ready = { intent, request: "" };
    if (!chunks.length) continue;
    check();
    // Each draft is independent: an inaccessible or incomplete status response
    // cannot suppress GET-only recovery of an already submitted sibling.
    try {
      const status = await fetch(apiPrefix + "/migrations/stage/" + digest, {
        headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(20000),
      });
      if (!status.ok) throw new Error("stage status unavailable");
      const { receipts } = await status.json() as { receipts?: { n: number; sha256: string; size: number }[] };
      if (!Array.isArray(receipts)) throw new Error("stage receipt list missing");
      const byIndex = new Map(receipts.map(part => [part.n, part]));
      row.verified = chunks.filter((hash, n) => {
        const part = byIndex.get(n);
        return part?.size === size && part.sha256 === hash;
      }).length;
      if (row.verified === chunks.length && receipts.length === chunks.length) {
        row.ready = { intent, request: JSON.stringify({ stage: digest }) };
      }
    } catch {
      row.unavailable = true;
    }
  }
  check();
  return result;
}

export function requestText(body: StoredLeaderboard, operationId: string) {
  return JSON.stringify({ body, baseVersion: 0, operationId });
}

export async function matchesIntent(body: StoredLeaderboard, item: ImportIntent) {
  return body.id === item.id && await digest(new TextEncoder().encode(requestText(body, item.operationId))) === item.digest;
}

export async function prepareImport(library: string, original: ArrayBuffer, project: RankingProject): Promise<RankingImport> {
  checkLibrary(library);
  const check = pinWorkVisit(library);
  const source = await digest(original);
  check();
  // The lock covers allocation only. Other tabs can resume a cancelled upload
  // without ever creating another work ID for the same unresolved import.
  const { intent, text } = await navigator.locks.request(namespace(library) + source, async () => {
    check();
    const prior = get(library, source);
    const id = prior?.id ?? crypto.randomUUID();
    const updatedAt = prior?.updatedAt ?? new Date().toISOString();
    const operationId = prior?.operationId ?? crypto.randomUUID();
    const state = createRankingProject({ activeId: "", boards: [] },
      { ...project, dataset: assignLegacyRowIds(project.dataset) }, id, updatedAt);
    const text = requestText(state.boards[0], operationId);
    const bytes = new TextEncoder().encode(text);
    const size = bytes.byteLength;
    if (size > 32 * 1024 * 1024) throw new Error("超过 32 MiB，请分批导入。");
    const hash = await digest(bytes);
    if (prior && prior.digest !== hash) throw new Error("原文件相同，但准备的正文或素材已变化。请核对原件和作品 " + id);
    const chunks: string[] = [];
    if (size > chunkSize) {
      for (let i = 0; i < size; i += chunkSize) chunks.push(await digest(bytes.subarray(i, i + chunkSize)));
    }
    const intent = prior ?? { library, source, id, operationId, updatedAt, digest: hash, originalSize: original.byteLength, size, chunks, submitted: false };
    check();
    if (!prior) persist(intent);
    return { intent, text };
  });
  check();
  try {
    const request = await stagePayload(text, undefined, true);
    check();
    return { intent, request };
  } finally {
    window.dispatchEvent(new Event(notice));
  }
}

export function confirmImport<T>(library: string, item: ImportIntent, submit: (check: () => void) => Promise<T>) {
  checkLibrary(library);
  const check = pinWorkVisit(library);
  if (library !== item.library) throw new Error(changed);
  return navigator.locks.request(key(item), async () => {
    check();
    const current = get(library, item.source);
    if (!current || current.id !== item.id || current.operationId !== item.operationId ||
        current.digest !== item.digest) throw new Error(changed);
    // A crash after this marker is never treated as evidence of a successful save.
    persist({ ...current, submitted: true });
    check();
    const saved = await submit(check);
    check();
    persist(current, true);
    return saved;
  });
}
