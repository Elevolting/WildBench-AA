import { apiPrefix } from "../../../shared/import-api";
import { itemsRoute, normalizeDocument, type Item } from "../../../shared/work-items";
import { validId, type WorkSummary } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import { workClient, WorkConflict } from "./work-client";

interface Origin {
  action: "create" | "copy" | "import";
  source: string;
  version: number;
}
export interface MatrixInput extends Origin { body: Item["body"] }
export interface MatrixIntent extends Origin {
  library: string;
  kind: "matrix";
  id: string;
  operationId: string;
  digest: string;
}

// One outstanding Center creation in a joined library. A filename, title,
// portable file, cell value or image must never go into the browser marker.
export const matrixIntentKey = (library: string) => "wildbench.matrix-create.v1." + library;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const storage = "无法核对浏览器中的矩阵创建记录，请检查存储权限和空间。";
const changed = "工作库或矩阵创建记录已变更，请回原库核对。";
const mismatch = "新矩阵已变更、移入回收站或与原操作不符，请在作品中心核对。";
const missing = "未查到新矩阵。请用相同操作、原版本和内容重试。";
const unavailable = "暂时无法核实矩阵创建结果，请保留原内容，稍后核对。";

function validOrigin({ action, source, version }: Origin) {
  return action === "create" ? source === "" && version === 0 :
    (action === "copy" || action === "import") && validId(source) && Number.isSafeInteger(version) && version > 0;
}

function read(library: string): MatrixIntent | undefined {
  try {
    const raw = localStorage.getItem(matrixIntentKey(library));
    if (raw === null) return;
    if (raw.length > 1024) throw new Error();
    const item = JSON.parse(raw) as MatrixIntent;
    if (item.library === library && item.kind === "matrix" && validOrigin(item) &&
        validId(item.id) && uuid.test(item.id) && item.id !== item.source &&
        validId(item.operationId) && uuid.test(item.operationId) && item.id !== item.operationId &&
        typeof item.digest === "string" && /^[0-9a-f]{64}$/.test(item.digest) &&
        Object.keys(item).length === 8 && JSON.stringify(item) === raw) return item;
  } catch { /* Never treat a damaged or inaccessible marker as permission to create. */ }
  throw new WorkConflict(storage);
}

export function pendingMatrix(library: string): { intent?: MatrixIntent; issue: string } {
  if (validId(library) && joinedHeaders()["X-WildBench-Library"] === library) {
    try { return { intent: read(library), issue: "" }; }
    catch { return { issue: storage }; }
  }
  return { issue: "" };
}

type Check = () => void;
async function locked<T>(library: string, prior: MatrixIntent | undefined, verify: Check,
    run: (check: Check, replace: (next?: MatrixIntent) => void) => Promise<T>) {
  if (!validId(library) || (prior && prior.library !== library)) throw new WorkConflict(changed);
  if (!navigator.locks) throw new WorkConflict("浏览器无法协调多标签页创建矩阵，请保留原内容。");
  const key = matrixIntentKey(library);
  return navigator.locks.request(key, { ifAvailable: true }, async lock => {
    let expected = prior;
    function check() {
      verify();
      if (!lock || joinedHeaders()["X-WildBench-Library"] !== library ||
          JSON.stringify(read(library)) !== JSON.stringify(expected)) throw new WorkConflict(changed);
    }
    function replace(next?: MatrixIntent) {
      check();
      try {
        if (next) localStorage.setItem(key, JSON.stringify(next));
        else localStorage.removeItem(key);
        if (JSON.stringify(read(library)) !== JSON.stringify(next)) throw new Error();
      } catch { throw new WorkConflict(storage); }
      expected = next;
    }
    check();
    return run(check, replace);
  });
}

async function digest({ library, kind, action, source, version, id, operationId }: MatrixIntent, body: Item["body"]) {
  const data = JSON.stringify([library, kind, action, source, version, id, operationId, body]);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function lookup(path: string, check: Check, operation?: string) {
  check();
  try {
    const response = await fetch(apiPrefix + itemsRoute + path, {
      headers: { ...joinedHeaders(), ...(operation && { "X-WildBench-Operation": operation }) },
      cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    const result = await response.json();
    check();
    return { response, result };
  } catch (error) {
    check();
    throw new WorkConflict(unavailable, { cause: error });
  }
}

// A receipt 404 can mean trash. Only detail NOT_FOUND corroborated by the
// directory permits an explicit retry, and always with the original ID/token.
async function inspect(intent: MatrixIntent, check: Check) {
  const path = "/" + intent.id;
  const { response, result: item } = await lookup(path, check);
  if (response.status === 404 && item?.error === "NOT_FOUND") {
    const listing = await lookup("", check);
    const rows: WorkSummary[] = listing.result?.items;
    if (!listing.response.ok || !Array.isArray(rows) ||
        rows.some(row => !validId(row?.id) || row.id === intent.id)) throw new WorkConflict(unavailable);
    return null;
  }
  if (!response.ok) throw new WorkConflict(unavailable);
  if (item?.id !== intent.id || item.version !== 1 || item.body?.id !== intent.id || item.body.kind !== "matrix" ||
      typeof item.body.document !== "string" || await digest(intent, item.body) !== intent.digest) {
    throw new WorkConflict(mismatch);
  }
  // The default receipt kind is matrix. Edit receipts deliberately reject v1;
  // keep that stricter rule separate from this baseVersion=0 creation.
  const receipt = await lookup(path + "/receipt", check, intent.operationId);
  if (!receipt.response.ok || receipt.result?.version !== 1 || receipt.result.acceptedVersion !== 1) {
    throw new WorkConflict(mismatch);
  }
  return item as Item;
}

// No input = GET-only recovery, also on a cold start. A portable file is
// self-contained; only a copy requires an active, same-version local source.
export function commitMatrix(library: string, prior: MatrixIntent | undefined, input: MatrixInput | undefined,
    verify: Check, apply: (saved: Item, check: Check) => Promise<void>) {
  return locked(library, prior, verify, async (check, replace) => {
    if (!prior && !input) throw new WorkConflict(changed);
    if (input && (!validOrigin(input) || input.body.kind !== "matrix" ||
        (input.action !== "create" && input.body.id !== input.source))) throw new WorkConflict(changed);
    const intent: MatrixIntent = prior ?? {
      library, kind: "matrix", action: input!.action, source: input!.source, version: input!.version,
      id: crypto.randomUUID(), operationId: crypto.randomUUID(), digest: "",
    };
    const { id, operationId, source } = intent;
    if (input) {
      // Match the full body workClient.save will send, including envelope
      // extensions. Normalize the original text, not an already transformed copy.
      const body = { ...input.body, id, document: normalizeDocument("matrix", input.body.document) };
      const hash = await digest(intent, body);
      if (prior && (input.action !== prior.action || input.source !== source ||
          input.version !== prior.version || hash !== prior.digest)) {
        throw new WorkConflict("操作、来源、版本或内容与待核对矩阵不同，未重提。");
      }
      if (!prior) intent.digest = hash;
    }
    let saved = prior ? await inspect(intent, check) : null;
    if (!saved) {
      if (!input) throw new WorkConflict(missing);
      if (intent.action === "copy") {
        const { response, result } = await lookup("/" + source + "/metadata", check);
        if (!response.ok || result?.id !== source || result.kind !== "matrix" || result.version !== intent.version) {
          throw new WorkConflict("原矩阵已变化或不可用，请刷新工作库后核对。");
        }
      }
      if (!prior) replace(intent);
      check();
      const item: Item = { id, version: 0, body: input.body };
      try { await workClient.save(item, input.body.document, { operationId, verify: check }); }
      catch (error) {
        check();
        if (error instanceof WorkConflict) throw error;
      }
      saved = await inspect(intent, check);
      if (!saved) throw new WorkConflict(missing);
    }
    check();
    // Even after a valid 200, directory adoption can fail or arrive late.
    // Keep the marker until the caller has rechecked the exact live target.
    await apply(saved, check);
    replace();
    return saved;
  });
}

export function dismissMatrix(library: string, prior: MatrixIntent, verify: Check) {
  return locked(library, prior, verify, async (_, replace) => { replace(); });
}
