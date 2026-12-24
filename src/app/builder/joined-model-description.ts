import { sameDocumentValue } from "../../shared/document-json";
import { apiPrefix } from "../../shared/import-api";
import { parseCustomData, readDetails, serializeCustomData } from "../../shared/model-card-records";
import { itemsRoute, readAsset, type Item } from "../../shared/work-items";
import { validId } from "../../shared/work-library";
import type { JoinedChange } from "./joined-item";
import { workClient, WorkConflict } from "./studio/work-client";
import { joinedHeaders } from "./work-session-headers";

// Still a WorkConflict for callers guarding retries. The receipt itself
// could not be verified; this is not proof of a competing edit.
export class ModelReceiptUnknown extends WorkConflict {}

export interface ModelOperation {
  library: string;
  id: string;
  operationId: string;
  baseVersion: number;
  previous?: { operationId: string; baseVersion: number };
}

const models = "workspace-models";
const unknown = "未能核对模型卡回执，请保留待稿，检查工作库和回收站。";
const validText = (text: string | null) => text === null ||
  (typeof text === "string" && text !== "" && text.trim() === text);

export function saveModelDescription(operation: ModelOperation, cardId: string, original: string | null,
    target: string | null, attempted?: string | null, onWrite?: () => void): Promise<JoinedChange> {
  return saveCardText("description", operation, cardId, original, target, attempted, onWrite);
}

// Purpose is a separate, in-form intent. Do not reuse persistent description
// deltas or derive the field from the text, HTTP payload or operation token.
export function saveModelPurpose(operation: ModelOperation, cardId: string, original: string | null,
    target: string | null, attempted?: string | null, onWrite?: () => void): Promise<JoinedChange> {
  return saveCardText("purpose", operation, cardId, original, target, attempted, onWrite);
}

export type CardPair = { description: string | null; purpose: string | null };

// One immutable edit, not a sequence of two scalar saves. A retry can
// verify the exact operation but cannot chain through a newer generation.
export function saveModelPair(operation: ModelOperation, cardId: string, original: CardPair,
    target: CardPair, verify?: () => void, onWrite?: () => void): Promise<JoinedChange> {
  return saveCardText("description", operation, cardId, original.description, target.description,
    undefined, onWrite, { original: original.purpose, target: target.purpose, verify });
}

// Custom IDs derive from [provider,name], not a permanent card UUID. A delete
// followed by a same-name creation would reuse one. Do not rebase a pending
// edit across even an apparently unrelated, unattributed revision.
async function saveCardText(field: "description" | "purpose", operation: ModelOperation, cardId: string,
    original: string | null, target: string | null, attempted?: string | null,
    onWrite?: () => void, pair?: { original: string | null; target: string | null; verify?: () => void }): Promise<JoinedChange> {
  const label = pair ? "简介与用途" : field === "description" ? "简介" : "用途";
  const changed = `模型库版本或自建卡已变化，无法确认仍是原卡。本次${label}未覆盖工作库，请保留待稿核对。`;
  const { library, id, operationId, baseVersion, previous } = operation;
  const firstVersion = previous?.baseVersion ?? baseVersion;
  if (id !== models || !validId(library) || !validId(operationId) ||
      !Number.isSafeInteger(firstVersion) || firstVersion < 1 ||
      !Number.isSafeInteger(baseVersion) || baseVersion < firstVersion || baseVersion > firstVersion + 1 ||
      typeof cardId !== "string" || !cardId.startsWith("custom:") || !validText(original) || !validText(target) ||
      (pair && (previous !== undefined || !validText(pair.original) || !validText(pair.target) ||
        original === target || pair.original === pair.target)) ||
      (previous ? !validId(previous.operationId) || previous.operationId === operationId ||
        attempted === undefined || !validText(attempted) || attempted === original : attempted !== undefined)) {
    throw new WorkConflict(`待核对的${label}与原模型卡或操作不符。`);
  }
  const check = () => {
    pair?.verify?.();
    if (joinedHeaders()["X-WildBench-Library"] !== library) throw new WorkConflict("工作库已切换，未写入新库。");
  };

  async function current() {
    check();
    const item = await workClient.read(id);
    check();
    if (item.id !== id || item.body.id !== id || item.body.kind !== "asset" ||
        !Number.isSafeInteger(item.version) || item.version < baseVersion ||
        ("catalogRemoved" in item.body && item.body.catalogRemoved !== false)) throw new WorkConflict(changed);
    const asset = readAsset(item.body.document);
    // Refuse non-canonical inputs rather than dropping unrecognised fields of
    // an entire collection while changing one scalar on one existing card.
    if (!asset.modelLibrary || !sameDocumentValue(asset, JSON.parse(item.body.document))) throw new WorkConflict(changed);
    const data = parseCustomData(asset.modelLibrary);
    const model = data.models.find(m => m.id === cardId);
    if (!model || Object.hasOwn(data.descriptions, cardId)) throw new WorkConflict(changed);
    return { item, asset, data, value: model.details?.[field] ?? null, purpose: model.details?.purpose ?? null };
  }

  async function receipt(token: string): Promise<{ version: number; acceptedVersion: number | null }> {
    check();
    try {
      const response = await fetch(apiPrefix + itemsRoute + "/" + models + "/receipt", {
        headers: { ...joinedHeaders(), "X-WildBench-Operation": token, "X-WildBench-Receipt-Kind": "model" },
        cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(unknown);
      const { version, acceptedVersion } = await response.json();
      check();
      if (!Number.isSafeInteger(version) || version < baseVersion ||
          (acceptedVersion !== null && (!Number.isSafeInteger(acceptedVersion) ||
            acceptedVersion <= firstVersion || acceptedVersion > version))) throw new Error(unknown);
      return { version, acceptedVersion };
    } catch (cause) { throw new ModelReceiptUnknown(unknown, { cause }); }
  }

  async function accepted(item: Item, token: string) {
    const proof = await receipt(token);
    check();
    if (proof.version !== item.version) throw new ModelReceiptUnknown(unknown);
    return proof.acceptedVersion;
  }

  // A response to the proof read can itself be delayed. Re-check the
  // active body after it arrives, including cold retry and verified no-op.
  async function confirmHead(expected: Item) {
    const { item: head } = await current();
    if (head.version !== expected.version || head.body.document !== expected.body.document) {
      throw new WorkConflict("模型卡回执对应 v" + expected.version + "，当前模型库为 v" + head.version +
        "。请保留待稿并刷新核对。");
    }
  }

  const { item, asset, data, value, purpose } = await current();
  const first = previous ? await accepted(item, previous.operationId) : null;
  if (first !== null && first !== firstVersion + 1) throw new WorkConflict(changed);
  const expected = first ?? firstVersion;
  const acceptedHere = await accepted(item, operationId);
  if (baseVersion > expected) throw new WorkConflict(changed);
  if (acceptedHere !== null) {
    if (acceptedHere !== expected + 1 || item.version !== acceptedHere || value !== target ||
        (pair && purpose !== pair.target)) throw new WorkConflict(changed);
    await confirmHead(item);
    return { before: item, after: item };
  }
  if (item.version !== expected || value !== (first === null ? original : attempted) ||
      (pair && purpose !== pair.original)) throw new WorkConflict(changed);
  if (value === target) {
    await confirmHead(item);
    return { before: item, after: item };
  }

  const fields = pair ? { description: target ?? undefined, purpose: pair.target ?? undefined } : { [field]: target ?? undefined };
  const next = JSON.stringify({ ...asset, modelLibrary: serializeCustomData({ ...data, models: data.models.map(card =>
    card.id === cardId ? { ...card, details: readDetails({ ...card.details, ...fields }) } : card) }) });
  check();
  onWrite?.();
  let uncertain = false, after: Item | undefined;
  try {
    after = await workClient.save(item, next, { operationId, verify: () => { uncertain = true; } });
  } catch (error) {
    if (!uncertain) throw error;
  }
  check();
  if (after && (after.id !== id || after.version !== expected + 1 || after.body.id !== id ||
      after.body.kind !== "asset" || after.body.document !== next)) throw new ModelReceiptUnknown(unknown);
  if (!uncertain && after) {
    // A delayed first 200 proves a revision, not that the custom card still
    // exists. A newer catalog may even contain a replacement with the same ID.
    const proof = await receipt(operationId);
    check();
    if (proof.acceptedVersion !== after.version) throw new ModelReceiptUnknown(unknown);
    if (proof.version !== after.version) {
      throw new WorkConflict(`本次${label}已写入 v${after.version}，模型库已到 v${proof.version}。原卡可能已变化，请保留待稿核对。`);
    }
    await confirmHead(after);
    return { before: item, after };
  }
  const head = await current();
  if (await accepted(head.item, operationId) !== expected + 1) throw new ModelReceiptUnknown(unknown);
  if (head.item.version !== expected + 1 || head.value !== target || head.item.body.document !== next) throw new WorkConflict(changed);
  await confirmHead(head.item);
  return { before: item, after: head.item };
}
