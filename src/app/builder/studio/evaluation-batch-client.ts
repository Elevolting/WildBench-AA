import {
  evaluationBatchRoute, evaluationRequestText, type EvaluationBatch, type EvaluationReceipt,
  type EvaluationUndo, type EvaluationUndoPreview,
} from "../../../shared/evaluation-batch";
import { apiPrefix } from "../../../shared/import-api";
import { validId } from "../../../shared/work-library";
import { storageDigest } from "../storage-receipts";
import { joinedHeaders } from "../work-session-headers";

const route = apiPrefix + evaluationBatchRoute;
type Intent = { library: string; batchId: string; digest: string };
export type Pending = Intent & { body: string; path: string };
export class BatchRejected extends Error {}

function check(library: string) {
  const headers = joinedHeaders();
  if (!library || headers["X-WildBench-Library"] !== library) throw new Error("请返回原工作库核对批次。");
  return headers;
}

function path(id: string) {
  if (!validId(id)) throw new Error("批次或作品标识无效。");
  return "/" + id;
}

function undoPath(batchId: string, id: string) {
  return path(batchId) + "/undo" + path(id);
}

// Only a local lookup key and the SHA-256 of the exact intent survive closing
// the panel. Never persist the source file, measurements or a replayable POST.
const key = (library: string) => "wildbench.evaluation-pending.v1." + library + ":";
export function awaiting(library: string) {
  const intents: Intent[] = [];
  const prefix = key(library);
  for (let n = 0; n < localStorage.length; n++) {
    const name = localStorage.key(n);
    if (!name?.startsWith(prefix)) continue;
    const batchId = name.slice(prefix.length);
    const digest = localStorage.getItem(name);
    if (validId(batchId) && digest && /^[a-f0-9]{64}$/.test(digest)) intents.push({ library, batchId, digest });
  }
  return intents;
}

function forget(intent: Intent) {
  const name = key(intent.library) + intent.batchId;
  try {
    if (localStorage.getItem(name) === intent.digest) localStorage.removeItem(name);
  } catch { /* The receipt is authoritative even if a lookup hint remains. */ }
}

export async function prepareBatch(input: EvaluationBatch | EvaluationUndo, undo?: EvaluationUndoPreview): Promise<Pending> {
  const { library } = input;
  check(library);
  const batchId = "targets" in input ? input.batchId : input.operationId;
  if (!validId(batchId) || ("targets" in input) === !!undo) throw new Error("批次类型或标识错误。");
  const digest = await storageDigest(evaluationRequestText(input, undo?.batchId, undo?.id));
  check(library);
  if (!digest) throw new Error("无法生成批次校验摘要。");
  return { library, batchId, digest, body: JSON.stringify(input), path: undo ? undoPath(undo.batchId, undo.id) : "" };
}

async function call<T>(library: string, suffix: string, digest?: string, body?: string): Promise<T> {
  const response = await fetch(route + suffix, {
    method: body ? "POST" : "GET", cache: "no-store", signal: AbortSignal.timeout(20000),
    headers: { ...check(library), ...(digest ? { "X-WildBench-Evaluation-Digest": digest } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}) },
    body,
  });
  check(library);
  if (response.status === 409) throw new BatchRejected("作品版本或批次已变化，旧确认失效。请刷新目录并重新核对差异。");
  if (response.status === 422) {
    const rejection: unknown = await response.json().catch(() => undefined);
    check(library);
    if (rejection && typeof rejection === "object" && "error" in rejection && rejection.error === "NO_CHANGE") {
      throw new BatchRejected("未发现可写变更。原记录与版本未改变。");
    }
  }
  if (response.status === 422 || response.status === 400 || response.status === 413) {
    throw new BatchRejected("未发现可写变更，或批次、口径、选择不符合要求。请重新预览。");
  }
  if (response.status === 404 && !body) throw new Error("未找到对应记录，请核对工作库与批次标识。");
  if (!response.ok) throw new Error("请求未完成（" + response.status + "）。");
  const result = await response.json();
  check(library);
  if (result?.library !== library) throw new Error("批次工作库不符。");
  return result;
}

function validate(receipt: EvaluationReceipt) {
  if (!validId(receipt?.batchId) || !Array.isArray(receipt?.targets) || !receipt.targets.length ||
      !receipt.targets.every(t => validId(t.id) && Array.isArray(t.cells) &&
        Number.isSafeInteger(t.baseVersion) && t.baseVersion > 0 &&
        (t.acceptedVersion === null || t.acceptedVersion === t.baseVersion + 1))) {
    throw new Error("批次回执不完整。");
  }
  return receipt;
}

export async function readBatch(library: string, batchId: string, digest?: string) {
  const { receipt } = await call<{ receipt: EvaluationReceipt }>(library, path(batchId), digest);
  if (digest ? validate(receipt).requestDigest !== digest : validate(receipt).batchId !== batchId) {
    throw new Error("批次回执与原请求不一致。");
  }
  if (digest) forget({ library, batchId, digest });
  return receipt;
}

export async function submitBatch(intent: Pending) {
  const { library, batchId, digest, body } = intent;
  check(library);
  const name = key(library) + batchId;
  try {
    localStorage.setItem(name, digest);
    if (localStorage.getItem(name) !== digest) throw new Error();
  } catch {
    throw new Error("无法保存本地核对凭据，本次请求未发出。");
  }
  try {
    const { receipt } = await call<{ receipt: EvaluationReceipt }>(library, intent.path, undefined, body);
    if (validate(receipt).requestDigest !== digest) throw new Error("回执摘要不匹配。");
    forget(intent);
    return receipt;
  } catch (error) {
    if (error instanceof BatchRejected) forget(intent);
    throw error;
  }
}

export async function batchHistory(library: string) {
  const { batches } = await call<{ batches: EvaluationReceipt[] }>(library, "");
  return batches.map(validate);
}

export async function undoPreview(library: string, batchId: string, id: string) {
  const { preview } = await call<{ preview: EvaluationUndoPreview }>(library, undoPath(batchId, id));
  if (preview?.batchId !== batchId || preview.id !== id || !Number.isSafeInteger(preview.baseVersion) ||
      !Array.isArray(preview.cells)) throw new Error("无法核对批次与目标作品。");
  return preview;
}
