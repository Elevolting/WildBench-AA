import { apiPrefix } from "../../shared/import-api";
import { itemsRoute, normalizeDocument, type Item } from "../../shared/work-items";
import { modelReceiptHeaders } from "./joined-model-action";
import { ModelReceiptUnknown } from "./joined-model-description";
import { WorkConflict, workClient } from "./studio/work-client";
import { joinedHeaders } from "./work-session-headers";

const changed = "原卡或本次修改的字段已变化，无法安全撤销。双字段修改须一起撤销，未覆盖工作库。";
const unknown = "未能核对撤销回执。请保留待稿，重新点击撤销时会先核对原操作。";

export class RetiredUndo extends WorkConflict {}

type History = { after: Item; operationId: string };
type Attempt = { base: number; operationId: string; document: string };
// Scope to the undo entry, not a card name. Refresh of the same catalog
// retains the entry. A different library or a new edit never inherits it.
const attempts = new WeakMap<History, Attempt>();

export async function undoJoinedModels(history: History, library: string, assertLive: () => void,
    inverse: (item: Item) => string, batch: string): Promise<Item> {
  const id = history.after.id;
  if (batch ? !/^legacy-[a-f0-9]{64}$/.test(id) || !/^[a-f0-9]{64}$/.test(batch) : id !== "workspace-models") {
    throw new RetiredUndo(changed);
  }
  const path = apiPrefix + itemsRoute + "/" + id;
  const from = history.after.version;
  function check() {
    assertLive();
    if (!library || joinedHeaders()["X-WildBench-Library"] !== library) {
      throw new WorkConflict("工作库已切换，未向新库提交撤销。");
    }
  }
  async function read() {
    check();
    const item = await workClient.read(id);
    check();
    if (item.id !== id || item.body.id !== id || item.body.kind !== "asset" ||
        !Number.isSafeInteger(item.version) || item.version < from ||
        ("catalogRemoved" in item.body && item.body.catalogRemoved !== false)) throw new RetiredUndo(changed);
    return item;
  }

  // A matching value is not a receipt, and even a 200 may be stale by
  // the time it arrives. Only adopt the exact active revision we wrote.
  async function reconcile(attempt: Attempt, saved?: Item) {
    check();
    try {
      const response = await fetch(path + "/receipt", {
        headers: modelReceiptHeaders(attempt.operationId, batch),
        cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(unknown);
      const { version, acceptedVersion } = await response.json();
      check();
      if (!Number.isSafeInteger(version) || version < attempt.base) throw new Error(unknown);
      if (acceptedVersion === null) return null;
      if (acceptedVersion !== attempt.base + 1 || acceptedVersion > version) throw new Error(unknown);
      const newer = (head: number) => new RetiredUndo(
        "撤销已写入 v" + acceptedVersion + "，模型库已到 v" + head + "。请保留本地待稿，刷新核对。");
      if (version > acceptedVersion) throw newer(version);
      // Migrated cards: the batch proof itself may have been held in
      // transit. Check the returned snapshot, then re-read the same asset.
      const matches = (item: Item) => item.version === version && item.id === id && item.body.id === id &&
        item.body.kind === "asset" && item.body.document === attempt.document;
      if (batch && saved && !matches(saved)) throw new Error(unknown);
      const head = batch || !saved ? await read() : saved;
      if (head.version > version) throw newer(head.version);
      if (!matches(head)) throw new Error(unknown);
      return head;
    } catch (cause) {
      check();
      if (cause instanceof RetiredUndo) throw cause;
      throw new ModelReceiptUnknown(unknown, { cause });
    }
  }

  const prior = attempts.get(history);
  if (prior) {
    const accepted = await reconcile(prior);
    if (accepted) return accepted;
  }
  const current = await read();
  const to = current.version;
  if (batch) {
    // Do not infer continuity across migrated snapshots. Undo only the
    // original operation at its exact active head and in the selected batch.
    if (to !== from || current.body.document !== history.after.body.document) throw new RetiredUndo(changed);
    const response = await fetch(path + "/receipt", {
      headers: modelReceiptHeaders(history.operationId, batch), cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    check();
    if (response.status === 404) throw new RetiredUndo(changed);
    if (!response.ok) throw new WorkConflict("未核实迁移批次的原操作，未提交撤销。请稍后重试。");
    const proof = await response.json();
    check();
    if (proof.version !== from || proof.acceptedVersion !== from) throw new RetiredUndo(changed);
  } else {
    // Model IDs are derived from names. Only continuous, untouched fields
    // since the original accepted operation may be merged into this head.
    const response = await fetch(path + "/model-undo-proof/" + from + "/" + to, {
      headers: { ...joinedHeaders(), "X-WildBench-Operation": history.operationId },
      cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    check();
    if (response.status === 409) throw new RetiredUndo(changed);
    if (!response.ok) throw new WorkConflict("未核实原模型卡的版本历史，未提交撤销。请稍后重试。");
    const proof = await response.json();
    check();
    if (proof.library !== library || proof.id !== id || proof.version !== to ||
        proof.acceptedVersion !== from) throw new RetiredUndo(changed);
  }
  const document = normalizeDocument("asset", inverse(current));
  if (document === current.body.document) throw new RetiredUndo(changed);
  const attempt = prior ?? { operationId: crypto.randomUUID(), base: to, document };
  if (attempt.base !== to || attempt.document !== document) throw new RetiredUndo(changed);
  attempts.set(history, attempt);
  let saved: Item | undefined;
  try {
    // Stop workClient's transport retry. Reconcile first; only an explicit
    // subsequent click may resubmit the same operation against the same CAS.
    saved = await workClient.save(current, document, {
      operationId: attempt.operationId, modelBatch: batch || undefined, verify: () => { throw new ModelReceiptUnknown(unknown); },
    });
  } catch (issue) {
    if (issue instanceof WorkConflict && !(issue instanceof ModelReceiptUnknown)) throw new RetiredUndo(changed);
    // A network error or even a JSON 503 does not prove non-arrival.
    // Preserve the operation and verify it below, without a second PUT.
  }
  const accepted = await reconcile(attempt, saved);
  if (!accepted) throw new ModelReceiptUnknown("尚未查到撤销回执，请重新点击撤销核对并重试。");
  return accepted;
}
