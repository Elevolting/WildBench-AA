import { apiPrefix } from "../../shared/import-api";
import { sameDocumentValue } from "../../shared/document-json";
import { parseCustomData, serializeCustomData, type CustomModelData } from "../../shared/model-card-records";
import { itemsRoute, normalizeDocument, readAsset, type Item } from "../../shared/work-items";
import { verifyAction, type ActionFile } from "./_catalog/action-recovery";
import { ModelReceiptUnknown } from "./joined-model-description";
import { workClient, WorkConflict } from "./studio/work-client";
import { joinedHeaders } from "./work-session-headers";

const changed = "模型卡库版本已变化，不能确认仍是原卡。请下载待稿并刷新核对，未覆盖新版。";
const unknown = "未能核实本次模型卡回执。重试时将先核对原操作。";
type Attempt = { before: Item; document: string };
const attempts = new WeakMap<ActionFile, Attempt>();

export function modelReceiptHeaders(operationId: string, batch?: string) {
  const headers = joinedHeaders();
  headers["X-WildBench-Operation"] = operationId;
  headers["X-WildBench-Receipt-Kind"] = batch ? "migrated-model" : "model";
  if (batch) headers["X-WildBench-Migration-Batch"] = batch;
  return headers;
}

// Custom card IDs are derived from [provider,name]. Equality of even all
// fields cannot prove continuity. Never replay a transform on a newer head.
export async function saveCardAction(file: ActionFile, original: string,
    update: (state: CustomModelData) => CustomModelData, live: () => void, beforeWrite: () => void) {
  const { id, library, operationId, baseVersion, cardId, batch } = file.entry;
  function check() {
    live();
    verifyAction(file);
    if (joinedHeaders()["X-WildBench-Library"] !== library) throw new WorkConflict("工作库已切换，操作停止。");
  }
  async function read() {
    check();
    const item = await workClient.read(id);
    check();
    if (item.id !== id || item.body.id !== id || item.body.kind !== "asset" ||
        ("catalogRemoved" in item.body && item.body.catalogRemoved !== false) ||
        !Number.isSafeInteger(item.version) || item.version < baseVersion) throw new WorkConflict(changed);
    return item;
  }

  async function reconcile(attempt: Attempt, saved?: Item) {
    check();
    const matches = (item: Item) => item.version === baseVersion + 1 && item.id === id && item.body.id === id &&
      item.body.kind === "asset" && item.body.document === attempt.document &&
      (!("catalogRemoved" in item.body) || item.body.catalogRemoved === false);
    if (saved && !matches(saved)) throw new ModelReceiptUnknown(unknown);
    let proof;
    try {
      const response = await fetch(apiPrefix + itemsRoute + "/" + id + "/receipt", {
        headers: modelReceiptHeaders(operationId, batch),
        cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(unknown);
      proof = await response.json();
    } catch (cause) { throw new ModelReceiptUnknown(unknown, { cause }); }
    check();
    const { version, acceptedVersion } = proof;
    if (!Number.isSafeInteger(version) || version < baseVersion) throw new ModelReceiptUnknown(unknown);
    if (acceptedVersion === null) {
      if (version !== baseVersion) throw new WorkConflict(changed);
      return null;
    }
    if (acceptedVersion !== baseVersion + 1 || acceptedVersion > version) throw new ModelReceiptUnknown(unknown);
    const newer = (head: number) => new WorkConflict(
      "本次操作已写入 v" + acceptedVersion + "，卡库已到 v" + head + "。请下载待稿并刷新核对。");
    if (version > acceptedVersion) throw newer(version);
    // The receipt itself can be delayed. Re-read after it arrives, even
    // after an exact PUT acknowledgement; never publish an obsolete head.
    const after = await read();
    if (after.version > acceptedVersion) throw newer(after.version);
    if (!matches(after)) throw new ModelReceiptUnknown(unknown);
    return { before: attempt.before, after };
  }

  const prior = attempts.get(file);
  if (prior) {
    const result = await reconcile(prior);
    if (result) return result;
  }
  const before = await read();
  if (before.version !== baseVersion) throw new WorkConflict(changed);
  const asset = readAsset(before.body.document);
  if (!asset.modelLibrary || asset.modelLibrary !== original ||
      !sameDocumentValue(asset, JSON.parse(before.body.document))) throw new WorkConflict(changed);
  const data = parseCustomData(asset.modelLibrary);
  if (!data.models.some(card => card.id === cardId)) throw new WorkConflict(changed);
  const modelLibrary = serializeCustomData(update(data));
  const document = normalizeDocument("asset", JSON.stringify({ ...asset, modelLibrary }));
  if (prior && prior.document !== document) throw new WorkConflict(changed);
  if (document === before.body.document) return { before, after: before };
  const attempt = prior ?? { before, document };
  attempts.set(file, attempt);
  check();
  beforeWrite();
  let saved: Item | undefined;
  try {
    saved = await workClient.save(before, document, {
      operationId, modelBatch: batch, verify: () => { throw new ModelReceiptUnknown(unknown); },
    });
  } catch (issue) {
    if (issue instanceof WorkConflict && !(issue instanceof ModelReceiptUnknown)) throw new WorkConflict(changed);
    // Reconcile even after a proxy error or lost acknowledgement; no auto PUT.
  }
  const result = await reconcile(attempt, saved);
  if (!result) throw new ModelReceiptUnknown(unknown);
  return result;
}
