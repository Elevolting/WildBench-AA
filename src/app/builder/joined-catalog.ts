import { useSyncExternalStore } from "react";
import { parseCustomData, serializeCustomData, type CustomModelData } from "../../shared/model-card-records";
import { readAsset, type Item } from "../../shared/work-items";
import { sameDocumentValue } from "../../shared/document-json";
import { joinedDirectory, mergeFields } from "./joined-item";
import { workClient, WorkConflict } from "./studio/work-client";
import { warnUntilSaved } from "./use-unsaved-warning";
import { StorageRevisionConflict } from "./storage-revision";
import type { CustomProviderEntry } from "./custom-logos";

const modelsId = "workspace-models";
const prefix = "workspace-provider-";
const empty = serializeCustomData(parseCustomData(null));
type Entries = Record<string, CustomProviderEntry>;
type Change = { id: string; before: Item; after: Item };
type State = {
  library: string; models: string; providers: string; version: number;
  pending: boolean; error: string; conflict: boolean; recovery: string; undo?: Change;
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
export function closeCatalog() { generation++; active = null; emit(); }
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
function blankModels() {
  return template(modelsId, JSON.stringify({ name: "工作库模型卡", color: "#475569", logo: null, modelLibrary: empty }));
}
async function load(token: number) {
  const listing = await joinedDirectory();
  assertLive(token);
  const targets = listing.filter(row => row.id === modelsId || row.id.startsWith(prefix));
  if (targets.some(row => row.id === modelsId && row.trashed)) throw new WorkConflict("模型卡库已移入回收站，请先还原。");
  const entries: Entries = Object.create(null);
  let models = empty;
  let version = 0;
  await Promise.all(targets.filter(row => !row.trashed).map(async row => {
    const item = await workClient.read(row.id);
    if (item.id !== row.id) throw new WorkConflict("素材 ID 不一致。");
    if (row.id === modelsId) { models = modelText(item); version = item.version; }
    else if (!hidden(item)) {
      const provider = asset(item);
      if (Object.hasOwn(entries, provider.name)) throw new WorkConflict("工作库包含同名厂商，未自动覆盖。");
      entries[provider.name] = provider;
    }
  }));
  assertLive(token);
  return { models, version, providers: JSON.stringify(entries) };
}
export async function openCatalog(library: string) {
  const token = ++generation;
  const values = await load(token);
  assertLive(token);
  active = { ...values, library, pending: false, error: "", recovery: "", conflict: false };
  emit();
}
type Update = (current: Item) => { document: string; remove?: boolean };
type Result = { before: Item; after: Item };
async function run<T>(execute: (token: number) => Promise<T>, recovery = "") {
  if (!active || active.pending) throw new WorkConflict("资料库正在切换或保存，请稍后再试。");
  const token = generation;
  const stop = warnUntilSaved();
  active = { ...active, pending: true, error: "", conflict: false };
  emit();
  try {
    const result = await execute(token);
    assertLive(token);
    if (active) active = { ...active, pending: false, error: "", recovery: "", conflict: false };
    return result;
  } catch (issue) {
    if (token === generation && active) active = { ...active, pending: false,
      error: issue instanceof Error ? issue.message : String(issue), recovery: recovery || active.recovery,
      conflict: issue instanceof StorageRevisionConflict || issue instanceof WorkConflict };
    throw issue;
  } finally { stop(); emit(); }
}
export async function refreshCatalog() {
  await run(async token => {
    const data = await load(token);
    if (active) active = { ...active, ...data };
  });
}
async function updateItem(token: number, blank: Item, change: Update): Promise<Result> {
  for (let count = 0; count < 3; count++) {
    assertLive(token);
    const summary = (await joinedDirectory()).find(row => row.id === blank.id);
    assertLive(token);
    if (summary?.trashed) throw new WorkConflict("这份素材已被移入回收站，请先还原。");
    const before = summary ? await workClient.read(blank.id) : blank;
    assertLive(token);
    if (before.id !== blank.id || before.body.kind !== "asset") throw new WorkConflict("工作库素材身份不匹配。");
    const next = change(before);
    const body = { ...before.body, catalogRemoved: !!next.remove };
    if (sameDocumentValue(JSON.parse(next.document), JSON.parse(before.body.document)) && hidden(before) === !!next.remove && before.version) {
      return { before, after: before };
    }
    try {
      const after = await workClient.save({ ...before, body }, next.document);
      assertLive(token);
      return { before, after };
    } catch (issue) {
      if (!(issue instanceof WorkConflict) || count === 2) throw issue;
    }
  }
  throw new WorkConflict("工作库正在变化，本次未覆盖。");
}
function show(result: Result, undo?: Change) {
  if (!active) return;
  const { after } = result;
  if (after.id === modelsId) active = { ...active, undo, models: modelText(after), version: after.version };
  else {
    const providers: Entries = JSON.parse(active.providers);
    const data = asset(after);
    if (hidden(after)) delete providers[data.name];
    else Object.defineProperty(providers, data.name, { value: data, enumerable: true, configurable: true });
    active = { ...active, providers: JSON.stringify(providers), undo };
  }
}
function remember(result: Result) {
  const { before, after } = result;
  show(result, before === after ? active?.undo : { id: after.id, before, after });
}
export async function changeJoinedModels(update: (data: CustomModelData) => CustomModelData) {
  const draft = serializeCustomData(update(parseCustomData(active!.models)));
  return run(async token => {
    const result = await updateItem(token, blankModels(), item => ({
      document: JSON.stringify({ ...asset(item), modelLibrary: serializeCustomData(update(parseCustomData(modelText(item)))) }),
    }));
    remember(result);
    return parseCustomData(modelText(result.after)).models;
  }, draft);
}
export async function changeJoinedProvider(name: string, change: (entry: CustomProviderEntry | null) => CustomProviderEntry | null) {
  const initial: Entries = JSON.parse(active!.providers);
  const draft = change(Object.hasOwn(initial, name) ? initial[name] : null);
  return run(async token => {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name));
    const id = prefix + [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, "0")).join("");
    const blank = template(id, JSON.stringify({ name, color: "#475569", logo: null }));
    const result = await updateItem(token, blank, item => {
      const current = asset(item);
      if (current.name !== name) throw new WorkConflict("厂商身份不一致。");
      const next = change(item.version && !hidden(item) ? current : null);
      return { document: JSON.stringify(next ?? current), remove: !next };
    });
    remember(result);
  }, JSON.stringify({ name, draft }));
}

function asMap(text: string) {
  const data = parseCustomData(text);
  return JSON.parse(JSON.stringify({ ...data, models: Object.fromEntries(data.models.map(card => [card.id, card])) }));
}
export async function undoCatalog() {
  const history = active?.undo;
  if (!history) return;
  await run(async token => {
    const result = await updateItem(token, history.after, current => {
      if (history.id === modelsId) {
        const data = mergeFields(asMap(modelText(history.after)), asMap(modelText(history.before)), asMap(modelText(current))) as unknown as {
          models: Record<string, CustomModelData["models"][number]>; colors: CustomModelData["colors"]; descriptions: CustomModelData["descriptions"];
        };
        return { document: JSON.stringify({ ...asset(current),
          modelLibrary: serializeCustomData({ ...data, models: Object.values(data.models) }) }) };
      }
      if (current.version !== history.after.version) throw new WorkConflict("厂商已被其他页面更新，无法安全撤销。");
      return { document: history.before.body.document, remove: !history.before.version || hidden(history.before) };
    });
    show(result);
  });
}
