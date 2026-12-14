import { apiPrefix } from "../../../shared/import-api";
import { itemsRoute, normalizeDocument, type Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import { workClient, WorkConflict } from "./work-client";

// This is a receipt marker for an existing asset, not a saved draft. Do not
// retain a data URI, alias, provider name or any other document contents.
export type EditIntent = { library: string; id: string; version: number; operationId: string; digest: string };
const key = (library: string, id: string) => "wildbench.studio-asset-edit.v1." + library + "." + id;
const operation = /^studio-asset-edit-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const changed = "素材、工作库或待核对记录已变化，请保留原稿并重新核对。";
const storage = "无法核对本机素材修改记录，请检查浏览器存储权限和可用空间。";
const mismatch = "素材版本已变化、已回收或回执不符。未覆盖当前版本，请保留待稿并核对。";
const missing = "未核实该次修改入库。请保留待稿，按原内容重试保存。";
const different = "当前输入与待核对修改不同，请先下载待稿，不会用旧回执替换。";

function validVersion(version: number) {
  return Number.isSafeInteger(version) && version > 0 && version < Number.MAX_SAFE_INTEGER;
}

function read(library: string, id: string): EditIntent | undefined {
  try {
    const raw = localStorage.getItem(key(library, id));
    if (raw === null) return;
    if (raw.length > 1024) throw new Error();
    const item: EditIntent = JSON.parse(raw);
    if (item.library === library && item.id === id && validVersion(item.version) &&
        validId(item.operationId) && operation.test(item.operationId) && typeof item.digest === "string" &&
        /^[0-9a-f]{64}$/.test(item.digest) && Object.keys(item).length === 5 && JSON.stringify(item) === raw) return item;
  } catch { /* An unreadable marker is never permission to mint a new operation. */ }
  throw new WorkConflict(storage);
}

export function pendingEdit(library: string, id: string): { intent?: EditIntent; issue: string } {
  if (!validId(library) || !validId(id) || joinedHeaders()["X-WildBench-Library"] !== library) return { issue: "" };
  try { return { intent: read(library, id), issue: "" }; }
  catch { return { issue: storage }; }
}

async function digest({ library, id, version, operationId }: EditIntent, body: Item["body"]) {
  const bytes = new TextEncoder().encode(JSON.stringify([library, id, version, operationId, body]));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

function withEdit<T>(library: string, id: string, prior: EditIntent | undefined, verify: () => void,
    execute: (check: () => void, stage: (intent: EditIntent) => void) => Promise<T>) {
  if (!validId(library) || !validId(id) || (prior && (prior.library !== library || prior.id !== id))) {
    throw new WorkConflict(changed);
  }
  if (!navigator.locks) throw new WorkConflict("浏览器无法协调多标签页素材修改，请先下载待稿。");
  const name = key(library, id);
  return navigator.locks.request(name, { ifAvailable: true }, async lock => {
    let expected = prior;
    function check() {
      verify();
      if (!lock || joinedHeaders()["X-WildBench-Library"] !== library ||
          JSON.stringify(read(library, id)) !== JSON.stringify(expected)) throw new WorkConflict(changed);
    }
    check();
    const saved = await execute(check, intent => {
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
    return saved;
  });
}

// GET /:id can include a recycled work. A body match alone cannot prove
// ownership: require our operation and the exact active head in one receipt.
async function inspect(intent: EditIntent, check: () => void) {
  check();
  const head = await workClient.read(intent.id);
  check();
  if (head?.id !== intent.id || head.body?.id !== intent.id || head.body.kind !== "asset" ||
      (head.version !== intent.version && head.version !== intent.version + 1)) throw new WorkConflict(mismatch);
  const matches = head.version === intent.version + 1 && await digest(intent, head.body) === intent.digest;
  check();
  const response = await fetch(apiPrefix + itemsRoute + "/" + intent.id + "/receipt", {
    headers: { ...joinedHeaders(), "X-WildBench-Receipt-Kind": "studio-asset-edit",
      "X-WildBench-Operation": intent.operationId }, cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  const receipt = await response.json();
  check();
  if (!response.ok || receipt?.version !== head.version) throw new WorkConflict(mismatch);
  if (receipt.acceptedVersion === null && head.version === intent.version) return null;
  if (!matches || receipt.acceptedVersion !== intent.version + 1) throw new WorkConflict(mismatch);
  return head;
}

export function commitEdit(library: string, prior: EditIntent | undefined, item: Item, text: string | undefined,
    verify: () => void, readOnly = false) {
  const { id, version } = item;
  return withEdit(library, id, prior, verify, async (check, stage) => {
    const canWrite = text !== undefined && !readOnly;
    if (item.body.id !== id || item.body.kind !== "asset" || !validVersion(version) || (!prior && !canWrite) ||
        (prior && version !== prior.version && (text !== undefined || version !== prior.version + 1))) {
      throw new WorkConflict(mismatch);
    }
    const intent = prior ?? { library, id, version, operationId: "studio-asset-edit-" + crypto.randomUUID(), digest: "" };
    const document = text === undefined ? undefined : normalizeDocument("asset", text);
    if (document !== undefined) {
      const hash = await digest(intent, { ...item.body, id, document });
      if (prior && hash !== prior.digest) throw new WorkConflict(different);
      if (!prior) intent.digest = hash;
    }
    if (prior) {
      const saved = await inspect(intent, check);
      if (saved) return saved;
    }
    // A cold read or a "check only" click never retries a write.
    if (!canWrite || document === undefined) throw new WorkConflict(missing);
    if (!prior) stage(intent);
    check();
    try { await workClient.save(item, document, { operationId: intent.operationId, verify: check }); }
    catch (error) {
      check();
      if (error instanceof WorkConflict) throw error;
    }
    const saved = await inspect(intent, check);
    if (!saved) throw new WorkConflict(missing);
    return saved;
  });
}

export function dismissEdit(library: string, prior: EditIntent, verify: () => void) {
  return withEdit(library, prior.id, prior, verify, async () => {});
}
