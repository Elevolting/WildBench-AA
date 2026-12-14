import { apiPrefix } from "../../../shared/import-api";
import { itemsRoute, normalizeDocument, type Item } from "../../../shared/work-items";
import { validId, type WorkSummary } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import { request, workClient, WorkConflict } from "./work-client";

// One unresolved independent asset creation per joined library. The browser
// records identity and a digest, never a file name, alias, colour or image.
type Origin = { action: "create" | "copy" | "import"; source: string; version: number };
export type AssetInput = Origin & { body: Item["body"] };
export type AssetIntent = Origin & { library: string; id: string; operationId: string; digest: string };
const key = (library: string) => "wildbench.studio-asset.v1." + library;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const changed = "工作库或待核对素材已变更，请刷新后核对。";
const storage = "无法核对本机素材记录，请检查浏览器存储和可用空间。";
const mismatch = "素材已变化、移入回收站或与原操作不符。请核对原库，未重新创建。";
const missing = "未查到这份素材，请使用原来的操作和内容核对并重试。";
const different = "操作、来源版本或内容与待核对素材不同，未重新提交。";

function validOrigin({ action, source, version }: Origin) {
  if (action === "create") return source === "" && version === 0;
  return (action === "copy" || action === "import") && validId(source) && Number.isSafeInteger(version) && version > 0;
}

function read(library: string): AssetIntent | undefined {
  try {
    const raw = localStorage.getItem(key(library));
    if (raw === null) return;
    if (raw.length > 1024) throw new Error();
    const intent: AssetIntent = JSON.parse(raw);
    if (intent.library === library && validOrigin(intent) && intent.source !== intent.id &&
        validId(intent.id) && uuid.test(intent.id) && validId(intent.operationId) && uuid.test(intent.operationId) &&
        typeof intent.digest === "string" && /^[0-9a-f]{64}$/.test(intent.digest) &&
        Object.keys(intent).length === 7 && JSON.stringify(intent) === raw) return intent;
  } catch { /* Corrupt and inaccessible are not empty. */ }
  throw new WorkConflict(storage);
}

export function pendingAsset(library: string): { intent?: AssetIntent; issue: string } {
  if (!validId(library) || joinedHeaders()["X-WildBench-Library"] !== library) return { issue: "" };
  try { return { intent: read(library), issue: "" }; }
  catch { return { issue: storage }; }
}

async function digest({ library, action, source, version, id, operationId }: AssetIntent, body: Item["body"]) {
  const bytes = new TextEncoder().encode(JSON.stringify([library, action, source, version, id, operationId, body]));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

async function rows(id: string, check: () => void) {
  check();
  const result = await request<{ items: WorkSummary[] }>(itemsRoute);
  check();
  return result.items.filter(row => row.id === id);
}

// A stale detail may still show an old or recycled work. Check the creation
// operation and active head together, and never treat a missing receipt as a
// missing work. An explicit retry can reuse the same UUID only after absence.
async function inspect(intent: AssetIntent, check: () => void) {
  const url = apiPrefix + itemsRoute + "/" + intent.id;
  try {
    check();
    const response = await fetch(url, { headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(8000) });
    const item = await response.json();
    check();
    if (response.status === 404 && item?.error === "NOT_FOUND") {
      if ((await rows(intent.id, check)).length) throw new WorkConflict(mismatch);
      return null;
    }
    if (!response.ok) throw new Error();
    if (item?.id !== intent.id || item.version !== 1 || item.body?.id !== intent.id || item.body.kind !== "asset" ||
        typeof item.body.document !== "string" || await digest(intent, item.body) !== intent.digest) {
      throw new WorkConflict(mismatch);
    }
    check();
    const receipt = await fetch(url + "/receipt", {
      headers: { ...joinedHeaders(), "X-WildBench-Receipt-Kind": "studio-asset", "X-WildBench-Operation": intent.operationId },
      cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    const result = await receipt.json();
    check();
    if (!receipt.ok || result?.version !== 1 || result.acceptedVersion !== 1) throw new WorkConflict(mismatch);
    return item as Item;
  } catch (error) {
    if (error instanceof WorkConflict) throw error;
    throw new Error("未核实素材入库结果，请保留原件并稍后核对。", { cause: error });
  }
}

function withIntent<T>(library: string, prior: AssetIntent | undefined, verify: () => void,
    execute: (check: () => void, stage: (intent: AssetIntent) => void) => Promise<T>) {
  if (!validId(library) || (prior && prior.library !== library)) throw new WorkConflict(changed);
  if (!navigator.locks) throw new WorkConflict("浏览器无法协调多标签页素材操作，请保留原件。");
  const name = key(library);
  return navigator.locks.request(name, { ifAvailable: true }, async lock => {
    let expected = prior;
    function check() {
      verify();
      if (!lock || joinedHeaders()["X-WildBench-Library"] !== library ||
          JSON.stringify(read(library)) !== JSON.stringify(expected)) throw new WorkConflict(changed);
    }
    check();
    const result = await execute(check, intent => {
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
  });
}

// No input means read-only reconciliation, including cold starts. Hold the
// marker through the exact directory refresh, not merely until an HTTP 200.
export function commitAsset(library: string, prior: AssetIntent | undefined, input: AssetInput | undefined,
    verify: () => void, apply: (saved: Item) => Promise<void>) {
  return withIntent(library, prior, verify, async (check, stage) => {
    if ((!input && !prior) || (input && (!validOrigin(input) || input.body.kind !== "asset" ||
        (input.action !== "create" && input.body.id !== input.source) ||
        (prior && (input.action !== prior.action || input.source !== prior.source || input.version !== prior.version))))) {
      throw new WorkConflict(different);
    }
    const intent = prior ?? { library, action: input!.action, source: input!.source, version: input!.version,
      id: crypto.randomUUID(), operationId: crypto.randomUUID(), digest: "" };
    const { id, operationId } = intent;
    const body = input && { ...input.body, id, document: normalizeDocument("asset", input.body.document) };
    const hash = body && await digest(intent, body);
    if (prior && body && hash !== prior.digest) throw new WorkConflict(different);
    let saved = prior ? await inspect(intent, check) : null;
    if (!saved) {
      if (!body || !hash) throw new WorkConflict(missing);
      if (intent.action === "copy") {
        // Asset metadata is deliberately excluded from /metadata. The final
        // active listing verifies the exact source read used to form the copy.
        const matches = await rows(intent.source, check);
        const source = matches[0];
        if (matches.length !== 1 || source.kind !== "asset" || source.trashed !== false ||
            source.version !== intent.version) throw new WorkConflict("来源素材已变化，请刷新并核对原件。");
      }
      if (!prior) {
        intent.digest = hash;
        stage(intent);
      }
      check();
      try { await workClient.save({ id, version: 0, body }, body.document, { operationId, verify: check }); }
      catch (error) {
        check();
        if (error instanceof WorkConflict) throw error;
      }
      saved = await inspect(intent, check);
      if (!saved) throw new WorkConflict(missing);
    }
    check();
    await apply(saved);
    return saved;
  });
}

// Drop only the selected local marker, never a stored asset.
export function dismissAsset(library: string, prior: AssetIntent, verify: () => void) {
  return withIntent(library, prior, verify, async () => {});
}
