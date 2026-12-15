import { apiPrefix } from "../../shared/import-api";
import { itemsRoute, normalizeDocument, readAsset, type Item } from "../../shared/work-items";
import { joinedDirectory } from "./joined-item";
import { ModelReceiptUnknown } from "./joined-model-description";
import { RetiredUndo } from "./joined-model-undo";
import { workClient, WorkConflict } from "./studio/work-client";
import { joinedHeaders } from "./work-session-headers";

export type ProviderField = "alias" | "color" | "logo" | "remove" | "create" | "undo";
export type ProviderSource = { library: string; batch: string; id: string; baseVersion: number; name: string };
type Attempt = { operationId: string; before: Item; document: string; remove: boolean; intent: string };

// An explicit retry may reconcile only the same intent in the same selection.
// No second automatic PUT and no transfer of the retry to a refreshed catalog.
const attempts = new WeakMap<object, Attempt>();
const unknown = "未能核实厂商回执，请保留输入，重试时会先核对原操作。";
const changed = "厂商已在其他页面更改，不能确认仍是原条目。请保留待稿并刷新核对。";

export async function saveProvider(source: ProviderSource, field: ProviderField, owner: object, intent: string,
    transform: (item: Item) => { document: string; remove?: boolean },
    live: () => void, retiring: () => void, undoOperation?: string, stagedOperation?: string) {
  const { library, batch, id, name, baseVersion } = source;
  const path = apiPrefix + itemsRoute + "/" + id;
  const conflict = (reason = changed) => field === "undo" ? new RetiredUndo(reason) : new WorkConflict(reason);
  function check() {
    live();
    if (!library || joinedHeaders()["X-WildBench-Library"] !== library) throw new WorkConflict("已切换工作库，未继续提交。");
  }
  function headers() {
    check();
    const h = joinedHeaders();
    if (batch) h["X-WildBench-Migration-Batch"] = batch;
    return h;
  }
  async function read() {
    check();
    const item = await workClient.read(id);
    check();
    if (item.id !== id || item.body.id !== id || item.body.kind !== "asset" ||
        !Number.isSafeInteger(item.version) || item.version < baseVersion) throw conflict();
    const asset = readAsset(item.body.document);
    if (asset.name !== name || asset.modelLibrary !== undefined) throw conflict();
    return item;
  }
  async function prove(version: number) {
    if (field !== "undo" && version === baseVersion) return;
    if (!baseVersion || field === "remove" || field === "create") throw conflict();
    const h = headers();
    h["X-WildBench-Provider-Field"] = field;
    if (undoOperation) h["X-WildBench-Operation"] = undoOperation;
    const response = await fetch(path + "/provider-proof/" + baseVersion + "/" + version, {
      headers: h, cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    check();
    if (response.status === 409) throw conflict();
    if (!response.ok) throw new WorkConflict("未能核对厂商历史，未写入。");
    const proof = await response.json();
    check();
    if (proof.library !== library || proof.id !== id || proof.from !== baseVersion || proof.version !== version) throw conflict();
  }
  async function reconcile(attempt: Attempt, saved?: Item) {
    const { before, operationId, document, remove } = attempt;
    const matches = (item: Item) => item.id === id && item.body.id === id && item.body.kind === "asset" &&
      item.version === before.version + 1 && item.body.document === document &&
      ("catalogRemoved" in item.body ? item.body.catalogRemoved === remove : !remove);
    if (saved && !matches(saved)) throw new ModelReceiptUnknown(unknown);
    const h = headers();
    h["X-WildBench-Operation"] = operationId;
    h["X-WildBench-Receipt-Kind"] = "provider";
    try {
      const response = await fetch(path + "/receipt", { headers: h, cache: "no-store", signal: AbortSignal.timeout(8000) });
      check();
      // There may be no row at all after a failed first creation.
      if (response.status === 404 && before.version === 0 && !saved && !batch) return null;
      if (!response.ok) throw new Error(unknown);
      const { version, acceptedVersion } = await response.json();
      check();
      if (!Number.isSafeInteger(version) || version < before.version) throw new Error(unknown);
      if (acceptedVersion === null) {
        if (version !== before.version) throw conflict();
        return null;
      }
      if (acceptedVersion !== before.version + 1 || acceptedVersion > version) throw new Error(unknown);
      const advanced = (head: number) => conflict("本次厂商操作已写入 v" + acceptedVersion +
        "，当前为 v" + head + "。请保留待稿并刷新核对。");
      if (version > acceptedVersion) throw advanced(version);
      // Even a genuine active receipt may have been held in transit.
      const after = await read();
      if (after.version > acceptedVersion) throw advanced(after.version);
      if (!matches(after)) throw new Error(unknown);
      attempts.delete(owner);
      return { before, after, operationId };
    } catch (issue) {
      check();
      if (issue instanceof WorkConflict) throw issue;
      throw new ModelReceiptUnknown(unknown, { cause: issue });
    }
  }

  check();
  const prior = attempts.get(owner);
  if (prior) {
    if (prior.intent !== intent) throw new WorkConflict("请先核对此前的厂商修改，未改写其他内容。");
    const result = await reconcile(prior);
    if (result) return result;
  }
  const summary = (await joinedDirectory()).find(row => row.id === id);
  check();
  if (summary?.trashed || Boolean(summary) !== (baseVersion > 0) || (batch && !baseVersion)) throw conflict();
  const before: Item = summary ? await read() : {
    id, version: 0, body: { id, kind: "asset", document: JSON.stringify({ name, color: "#475569", logo: null }) },
  };
  await prove(before.version);
  check();
  const next = transform(before);
  const document = normalizeDocument("asset", next.document);
  const remove = !!next.remove;
  if (before.version && document === before.body.document &&
      ("catalogRemoved" in before.body && before.body.catalogRemoved === true) === remove) return { before, after: before };
  if (prior && (prior.before.version !== before.version || prior.document !== document || prior.remove !== remove)) throw conflict();
  const operationId = prior?.operationId ?? stagedOperation ?? "provider-" + (batch ? batch + "-" : "") + crypto.randomUUID();
  const body = { ...before.body, catalogRemoved: remove };
  const attempt = { operationId, before, document, remove, intent };
  attempts.set(owner, attempt);
  retiring();
  let saved: Item | undefined;
  try {
    saved = await workClient.save({ ...before, body }, document, {
      operationId, providerBatch: batch, verify: () => { throw new ModelReceiptUnknown(unknown); },
    });
  } catch (issue) {
    if (issue instanceof WorkConflict && !(issue instanceof ModelReceiptUnknown)) throw conflict();
    // A proxy failure or lost reply is not proof of absence. Reconcile once.
  }
  const result = await reconcile(attempt, saved);
  if (!result) throw new ModelReceiptUnknown(unknown);
  return result;
}
