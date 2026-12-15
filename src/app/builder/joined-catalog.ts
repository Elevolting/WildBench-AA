import { useSyncExternalStore } from "react";
import { parseCustomData, serializeCustomData, type CustomModelData } from "../../shared/model-card-records";
import { readAsset, migrationRoute, type Batch, type Item, normalizeDocument } from "../../shared/work-items";
import { sameDocumentValue } from "../../shared/document-json";
import { ModelReceiptUnknown, saveModelDescription, saveModelPair, saveModelPurpose } from "./joined-model-description";
import { stageProvider, forgetProvider, verifyProvider } from "./provider-recovery";
import { saveProvider, type ProviderField, type ProviderSource } from "./joined-provider";
import { saveCardAction } from "./joined-model-action";
import { forgetAction, type ActionFile } from "./_catalog/action-recovery";
import { RetiredUndo, undoJoinedModels } from "./joined-model-undo";
import { forgetPair, verifyPair, type PairFile } from "./_catalog/pair-recovery";
import { forgetPurpose, verifyPurpose, type PurposeFile } from "./_catalog/purpose-recovery";
import { purposeDraft, type PurposeIntent } from "./_catalog/purpose-intent";
import { descriptionDraft, descriptionHash, forgetDescription, verifyDescription, type DescriptionFile } from "./_catalog/description-recovery";
import { joinedDirectory, mergeFields } from "./joined-item";
import { workClient, WorkConflict, request } from "./studio/work-client";
import { warnUntilSaved } from "./use-unsaved-warning";
import { StorageRevisionConflict } from "./storage-revision";
import type { CustomProviderEntry } from "./custom-logos";

const modelsId = "workspace-models";
const prefix = "workspace-provider-";
const empty = serializeCustomData(parseCustomData(null));
type Entries = Record<string, CustomProviderEntry>;
type Change = { id: string; before: Item; after: Item; operationId: string };
type Source = { id: string; title: string };
// A display hint only: pending/receipt/recovery still govern all operations.
type CatalogReadFeedback = "reading" | "manual-refresh" | "read-failed";
type CatalogReadStart = Exclude<CatalogReadFeedback, "read-failed">;
type State = {
  batch: string; sources: Source[]; modelId: string; providerIds: Map<string, string>; providerVersions: Map<string, number>;
  library: string; models: string; providers: string; version: number;
  pending: boolean; error: string; conflict: boolean; receiptUnknown: boolean; recovery: string; undo?: Change;
  readFeedback?: CatalogReadFeedback;
};
let active: State | null = null;
let generation = 0;
const listeners = new Set<() => void>();
function emit() { for (const listener of listeners) listener(); }
export function subscribeCatalog(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function catalogState() { return active; }
export function useCatalogState() { return useSyncExternalStore(subscribeCatalog, catalogState, () => null); }
const batchKey = (library: string) => "wildbench.joined-catalog.v1:" + library;
function rememberBatch(library: string, batch: string) {
  try {
    if (batch) sessionStorage.setItem(batchKey(library), batch);
    else sessionStorage.removeItem(batchKey(library));
  } catch { /* The current selection still lives in the shared tab session. */ }
}
export function closeCatalog() {
  generation++;
  if (active) rememberBatch(active.library, "");
  active = null;
  emit();
}
function assertLive(token: number) {
  if (token !== generation) throw new WorkConflict("工作库已切换，操作已停止。");
}
function asset(item: Item) {
  if (item.body.kind !== "asset" || item.id !== item.body.id) throw new WorkConflict("工作库素材身份不匹配。");
  return readAsset(item.body.document);
}
function hidden(item: Item) { return "catalogRemoved" in item.body && item.body.catalogRemoved === true; }
function modelText(item: Item) {
  const text = asset(item).modelLibrary;
  if (text === undefined) throw new WorkConflict("指定作品不是模型卡库，未覆盖。");
  return text;
}
function template(id: string, document: string): Item {
  return { id, version: 0, body: { id, kind: "asset", document } };
}
function blankModels(id: string) {
  return template(id, JSON.stringify({ name: "工作库模型卡", color: "#475569", logo: null, modelLibrary: empty }));
}
class MissingSource extends WorkConflict {}
async function load(token: number, batch = "") {
  const listing = await joinedDirectory();
  assertLive(token);
  const history = listing.some(row => row.kind === "asset" && row.id.startsWith("legacy-"))
    ? await request<{ batches: Batch[] }>(migrationRoute) : { batches: [] };
  assertLive(token);
  const assets = new Map(listing.filter(row => row.kind === "asset").map(row => [row.id, row]));
  // Choose a migration batch explicitly. The same provider name can exist in
  // two old browsers, so never flatten their snapshots into the new library.
  const groups = history.batches.filter(item => !item.rolledBack &&
    item.rows.some(row => assets.has(row.id)));
  const sources = groups.map(item => ({ id: item.batchId, title: item.source + " · " + item.batchId.slice(0, 8) }));
  const selected = groups.find(item => item.batchId === batch);
  if (batch && !selected) throw new MissingSource("来源批次已回滚，请切回工作库默认资料。");
  const ids = selected ? new Set(selected.rows.map(row => row.id)) : undefined;
  const targets = [...assets.values()].filter(row => ids ? ids.has(row.id) : row.id === modelsId || row.id.startsWith(prefix));
  const entries: Entries = Object.create(null);
  const providerIds = new Map<string, string>();
  const providerVersions = new Map<string, number>();
  let models = empty;
  let modelId = selected ? "" : modelsId;
  let version = 0;
  // Bounded reads, avoiding a burst of 128 simultaneous images on large imports.
  for (let n = 0; n < targets.length; n += 6) {
    const items = await Promise.all(targets.slice(n, n + 6).filter(row => !row.trashed).map(async row => {
      const item = await workClient.read(row.id);
      if (item.id !== row.id || item.version < row.version) throw new WorkConflict("素材 ID 或版本不一致。");
      return item;
    }));
    assertLive(token);
    for (const item of items) {
      const provider = asset(item);
      if (provider.modelLibrary !== undefined || item.id === modelsId) {
        if (version) throw new WorkConflict("同批次有多份模型库，请分别核对原件。");
        modelId = item.id;
        models = modelText(item);
        version = item.version;
      } else {
        if (providerIds.has(provider.name)) throw new WorkConflict("同批次包含同名厂商，未自动覆盖。请分别迁移图标与厂商。");
        providerIds.set(provider.name, item.id);
        providerVersions.set(provider.name, item.version);
        if (!hidden(item)) entries[provider.name] = provider;
      }
    }
  }
  return { batch, sources, modelId, providerIds, providerVersions, models, version, providers: JSON.stringify(entries) };
}
export async function openCatalog(library: string) {
  const token = ++generation;
  let batch = "";
  try { batch = sessionStorage.getItem(batchKey(library)) ?? ""; } catch { /* optional */ }
  let error = "";
  const values = await load(token, batch).catch(issue => {
    if (!(issue instanceof MissingSource)) throw issue;
    rememberBatch(library, "");
    error = "此前选择的迁移批次已移除，已返回默认资料。";
    return load(token);
  });
  assertLive(token);
  active = { ...values, library, pending: false, error, recovery: "", conflict: !!error, receiptUnknown: false };
  emit();
}
type Update = (current: Item) => { document: string; remove?: boolean };
type Result = { before: Item; after: Item; operationId?: string };
async function run<T>(execute: (token: number) => Promise<T>, recovery = "", read?: CatalogReadStart) {
  if (!active || active.pending) throw new WorkConflict("资料库正在切换或保存，请稍后再试。");
  const token = generation;
  const stop = warnUntilSaved();
  active = { ...active, pending: true, error: "", conflict: false, receiptUnknown: false, readFeedback: read };
  emit();
  try {
    const result = await execute(token);
    assertLive(token);
    if (active) active = { ...active, pending: false, error: "", recovery: "", conflict: false, receiptUnknown: false, readFeedback: undefined };
    return result;
  } catch (issue) {
    if (token === generation && active) active = { ...active, pending: false, readFeedback: read ? "read-failed" : undefined,
      undo: issue instanceof RetiredUndo ? undefined : active.undo,
      error: issue instanceof Error ? issue.message : String(issue), recovery: recovery || active.recovery,
      receiptUnknown: issue instanceof ModelReceiptUnknown,
      conflict: issue instanceof StorageRevisionConflict || issue instanceof WorkConflict };
    throw issue;
  } finally { stop(); emit(); }
}
export async function refreshCatalog(batch = active?.batch ?? "", origin?: "button") {
  await run(async token => {
    const data = await load(token, batch);
    if (active) {
      rememberBatch(active.library, batch);
      // A trashed migrated collection disappears from the active listing.
      // Never reclassify a retained model undo as a provider edit (or vice versa).
      const history = active.undo;
      const sameRole = history && (history.id === active.modelId) === (history.id === data.modelId);
      active = { ...active, ...data, undo: active.batch === batch && sameRole ? history : undefined };
    }
  }, "", origin === "button" ? "manual-refresh" : "reading");
}
async function updateItem(token: number, blank: Item, change: Update): Promise<Result> {
  for (let count = 0; count < 3; count++) {
    assertLive(token);
    const summary = (await joinedDirectory()).find(row => row.id === blank.id);
    assertLive(token);
    if (summary?.trashed) throw new WorkConflict("这份素材已被移入回收站，请先还原。");
    if (!summary && (blank.version || blank.id.startsWith("legacy-"))) {
      throw new WorkConflict("原作品已移除或来源已回滚，本次没有覆盖。");
    }
    const before = summary ? await workClient.read(blank.id) : blank;
    assertLive(token);
    if (before.id !== blank.id || before.body.kind !== "asset") throw new WorkConflict("工作库素材身份不匹配。");
    const next = change(before);
    const body = { ...before.body, catalogRemoved: !!next.remove };
    if (sameDocumentValue(JSON.parse(normalizeDocument("asset", next.document)), JSON.parse(before.body.document)) && hidden(before) === !!next.remove && before.version) {
      return { before, after: before };
    }
    try {
      const operationId = crypto.randomUUID();
      const after = await workClient.save({ ...before, body }, next.document, { operationId, verify: () => {} });
      assertLive(token);
      if (after.id !== before.id || after.body.id !== before.id || after.version !== before.version + 1 ||
          hidden(after) !== !!next.remove || !sameDocumentValue(JSON.parse(after.body.document),
            JSON.parse(normalizeDocument("asset", next.document)))) {
        throw new Error("素材保存回执不一致，请刷新后核对。");
      }
      return { before, after, operationId };
    } catch (issue) {
      if (!(issue instanceof WorkConflict) || count === 2) throw issue;
    }
  }
  throw new WorkConflict("工作库正在变化，本次未覆盖。");
}
function show(result: Result, undo?: Change) {
  if (!active) return;
  const { after } = result;
  if (after.id === active.modelId) active = { ...active, undo, models: modelText(after), version: after.version };
  else {
    const providers: Entries = JSON.parse(active.providers);
    const data = asset(after);
    if (hidden(after)) delete providers[data.name];
    else Object.defineProperty(providers, data.name, { value: data, enumerable: true, configurable: true });
    const providerIds = new Map(active.providerIds).set(data.name, after.id);
    const providerVersions = new Map(active.providerVersions).set(data.name, after.version);
    active = { ...active, providerIds, providerVersions, providers: JSON.stringify(providers), undo };
  }
}
function remember(result: Result) {
  const { before, after } = result;
  const undo = result.operationId ? { id: after.id, before, after, operationId: result.operationId } : undefined;
  // An exact receipt recovered without its prior body cannot supply an
  // inverse. Do not present the preceding operation as this edit's Undo.
  const prior = active?.undo;
  const unchanged = after.id !== active?.modelId ||
    (prior?.id === after.id && prior.after.version === after.version);
  show(result, before === after ? (unchanged ? prior : undefined) : undo);
}
// An attempted edit may have committed even when we never receive a reply.
// Retire the previous inverse only after the input and operation preflight.
// A verified no-op and Undo's own uncertain receipt do not pass this point.
function retirePriorUndo(token: number) {
  assertLive(token);
  if (active?.undo) active = { ...active, undo: undefined };
}
// Never generate a full-library fallback for a two-field delta: after
// recreation that would splice an old submission into an unrelated card.
export async function commitPair(cardId: string, file: PairFile) {
  const { operation, original, target } = file.entry;
  if (!active || active.batch || active.modelId !== modelsId || active.library !== operation.library ||
      !active.version || !cardId.startsWith("custom:")) {
    throw new WorkConflict("模型卡来源已切换，未写入。请返回原工作库的默认资料。");
  }
  return run(async token => {
    const hash = await descriptionHash(cardId);
    const verify = () => {
      assertLive(token);
      verifyPair(file, operation.library, hash);
    };
    verify();
    const result = await saveModelPair(operation, cardId, original, target, verify, () => retirePriorUndo(token));
    assertLive(token);
    remember({ ...result, operationId: operation.operationId });
    try { forgetPair(file); } catch { /* Never remove a replacement. */ }
  });
}
export async function commitPurpose(intent: PurposeIntent, file?: PurposeFile) {
  const { operation, cardId, original, target, attempted } = intent;
  if (!active || active.batch || active.modelId !== modelsId || active.library !== operation.library ||
      !active.version || (!file && active.version !== operation.baseVersion)) {
    throw new WorkConflict("模型卡库已变化，未写入用途。请核对原稿。");
  }
  // Do not synthesize a "prior" catalog by editing a different head.
  const draft = active.version === operation.baseVersion ? purposeDraft(active.models, intent) : "";
  return run(async token => {
    // A recovered operation may itself have advanced this catalog. Keep the
    // original base: only the exact receipt chain can account for a new head.
    if (file) {
      const hash = await descriptionHash(cardId);
      assertLive(token);
      verifyPurpose(file, hash, intent);
    }
    const result = await saveModelPurpose(operation, cardId, original, target, attempted, () => retirePriorUndo(token));
    assertLive(token);
    remember({ ...result, operationId: operation.operationId });
    if (file) try { forgetPurpose(file); } catch { /* Preserve a concurrent replacement. */ }
  }, draft);
}
// The ordinary custom-card editor is the only persistence opt-in. Retain the
// original full JSON fallback in memory; only a scalar delta can be persisted.
export async function commitDescription(cardId: string, file: DescriptionFile) {
  const { operation, original, target, attempted, cardHash } = file.entry;
  if (!active || active.batch || active.modelId !== modelsId || operation.id !== modelsId ||
      active.library !== operation.library || !active.version || !cardId.startsWith("custom:")) {
    throw new WorkConflict("模型卡来源已切换，未写入。请返回原工作库的默认资料。");
  }
  // An older delta must not be spliced into a newer (possibly recreated) card.
  const base = operation.previous?.baseVersion ?? operation.baseVersion;
  const draft = active.version === base ? descriptionDraft(active.models, cardId, target) : "";
  return run(async token => {
    if (await descriptionHash(cardId) !== cardHash) throw new WorkConflict("模型卡身份不匹配，未写入。");
    assertLive(token);
    verifyDescription(file);
    const result = await saveModelDescription(operation, cardId, original, target, attempted, () => retirePriorUndo(token));
    assertLive(token);
    remember({ ...result, operationId: operation.operationId });
    try { forgetDescription(file); } catch { /* Never delete a replacement after an acknowledged save. */ }
  }, draft);
}
export async function commitCardAction(file: ActionFile, update: (state: CustomModelData) => CustomModelData) {
  const { library, id, baseVersion, operationId } = file.entry;
  return run(async token => {
    if (!active || active.batch !== (file.entry.batch ?? "") || active.library !== library ||
        active.modelId !== id || active.version !== baseVersion) {
      throw new WorkConflict("原模型卡库已切换或更新。请下载待稿并核对。");
    }
    const result = await saveCardAction(file, active.models, update,
      () => assertLive(token), () => retirePriorUndo(token));
    assertLive(token);
    remember({ ...result, operationId });
    try { forgetAction(file); } catch { /* Preserve another tab's replacement. */ }
  });
}
export async function changeJoinedModels(update: (data: CustomModelData) => CustomModelData) {
  const draft = serializeCustomData(update(parseCustomData(active!.models)));
  return run(async token => {
    if (!active?.modelId) throw new WorkConflict("此批次不含可用模型卡，请切换到默认资料后再创建。");
    const result = await updateItem(token, blankModels(active.modelId), item => ({
      document: JSON.stringify({ ...asset(item), modelLibrary: serializeCustomData(update(parseCustomData(modelText(item)))) }),
    }));
    remember(result);
    return parseCustomData(modelText(result.after)).models;
  }, draft);
}
export function providerSource(name: string): ProviderSource | null {
  if (!active) return null;
  return { name, library: active.library, batch: active.batch,
    id: active.providerIds.get(name) ?? "", baseVersion: active.providerVersions.get(name) ?? 0 };
}

export async function changeJoinedProvider(source: ProviderSource, field: ProviderField, draft: CustomProviderEntry | null,
    change: (entry: CustomProviderEntry | null) => CustomProviderEntry | null) {
  const { name, library, batch, baseVersion } = source;
  const owner = active?.providerVersions;
  const check = () => {
    if (!active || !owner || active.providerVersions !== owner || library !== active.library ||
        batch !== active.batch || (active.providerIds.get(name) ?? "") !== source.id) {
      throw new WorkConflict("厂商来源已切换，未写入。请回到原资料核对。");
    }
  };
  check();
  if (!owner) throw new WorkConflict("工作库已切换。");
  if (batch && !source.id) throw new WorkConflict("此批次没有该厂商，请切换到默认资料再创建。");
  // An untouched built-in has no override to retire. Do not stage a removal or consume another undo.
  if (!baseVersion && !draft && field !== "create") return;
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name));
  check();
  const id = source.id || prefix + [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, "0")).join("");
  const recovery = JSON.stringify({ name, draft, library, batch, id, baseVersion, field });
  return run(async token => {
    const file = stageProvider(owner, { ...source, id }, field, draft);
    try {
      const result = await saveProvider(file.entry, field, file, recovery, item => {
        const current = asset(item);
        const next = change(item.version && !hidden(item) ? current : null);
        return { document: JSON.stringify(next ?? current), remove: !next };
      }, () => { assertLive(token); check(); verifyProvider(file); }, () => retirePriorUndo(token),
      undefined, file.entry.operationId);
      assertLive(token);
      remember(result);
      try { forgetProvider(file); } catch { /* Do not erase a changed file. */ }
    } catch (issue) {
      if (issue instanceof WorkConflict && !(issue instanceof ModelReceiptUnknown) && active?.undo?.id === id) {
        retirePriorUndo(token);
      }
      if (file.offline && typeof window !== "undefined" && "localStorage" in window) {
        const message = (issue instanceof Error ? issue.message : String(issue)) + " 浏览器无法保留待稿，请在关闭前下载。";
        if (issue instanceof ModelReceiptUnknown) throw new ModelReceiptUnknown(message);
        if (issue instanceof WorkConflict || issue instanceof StorageRevisionConflict) throw new WorkConflict(message);
        throw new Error(message, { cause: issue });
      }
      throw issue;
    }
  }, recovery);
}

function asMap(data: CustomModelData, descriptionKeys: Set<string>) {
  // An omitted optional group is an empty set of fields, not a deletion of
  // every property a different editor might have added in the meantime.
  const models = Object.fromEntries(data.models.map(card => [card.id, { ...card, details: card.details ?? {} }]));
  const descriptions = Object.fromEntries([...descriptionKeys].map(key =>
    [key, Object.hasOwn(data.descriptions, key) ? data.descriptions[key] : {}]));
  return JSON.parse(JSON.stringify({ ...data, models, descriptions }));
}
function inverseModels(history: Change, current: Item) {
  const states = [history.after, history.before, current].map(item => parseCustomData(modelText(item)));
  const keys = new Set(states.flatMap(data => Object.keys(data.descriptions)));
  const [after, before, latest] = states.map(data => asMap(data, keys));
  const data = mergeFields(after, before, latest) as unknown as {
    models: Record<string, CustomModelData["models"][number]>; colors: CustomModelData["colors"]; descriptions: CustomModelData["descriptions"];
  };
  const descriptions = Object.fromEntries(Object.entries(data.descriptions)
    .filter(([, value]) => value && Object.keys(value).length));
  // mergeFields uses the first map's insertion order. Retain today's card
  // order when merging a peer edit; restore the original order on exact undo.
  const order = current.version === history.after.version ? states[1] : states[2];
  const keysInOrder = new Set([...order.models.map(card => card.id), ...Object.keys(data.models)]);
  const models = [...keysInOrder].filter(key => Object.hasOwn(data.models, key)).map(key => data.models[key]);
  return JSON.stringify({ ...asset(current),
    modelLibrary: serializeCustomData({ ...data, descriptions, models }) });
}
export async function undoCatalog() {
  const history = active?.undo;
  if (!history) return;
  await run(async token => {
    if (active && history.id === active.modelId) {
      const after = await undoJoinedModels(history, active.library, () => assertLive(token),
        current => inverseModels(history, current), active.batch);
      assertLive(token);
      show({ before: history.after, after });
      return;
    }
    const name = asset(history.after).name;
    if (!active || active.providerIds.get(name) !== history.id) throw new RetiredUndo("原厂商已更换，请刷新核对。");
    const source = { name, id: history.id, library: active.library, batch: active.batch, baseVersion: history.after.version };
    const result = await saveProvider(source, "undo", history, history.operationId, current => {
      if (current.version !== history.after.version) {
        if (!history.before.version || hidden(current) || hidden(history.after) || hidden(history.before)) {
          throw new WorkConflict("厂商已被其他页面更新，无法安全撤销。");
        }
        const values = [history.after, history.before, current].map(item => JSON.parse(item.body.document));
        // Icon data and its built-in variant make up one field.
        const [after, before, live] = values.map(({ logo, logoVariant, ...fields }) => ({ ...fields, icon: [logo, logoVariant ?? null] }));
        const merged = mergeFields(after, before, live) as { icon: [string | null, string | null] };
        const { icon: [logo, logoVariant], ...rest } = merged;
        return { document: JSON.stringify({ ...rest, logo, logoVariant: logoVariant ?? undefined }) };
      }
      return { document: history.before.body.document, remove: !history.before.version || hidden(history.before) };
    }, () => assertLive(token), () => {}, history.operationId);
    assertLive(token);
    show(result);
  });
}
