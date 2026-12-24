import { stageAction, type ActionSource, type CardAction, type ActionFile } from "./_catalog/action-recovery";
import { catalogState, changeJoinedModels, commitCardAction, subscribeCatalog } from "./joined-catalog";
import { useSyncExternalStore } from "react";
import { sameDocumentValue } from "../../shared/document-json";
import { createLibraryEvents } from "./library-events";
import { mergeCardDescription, mergeCardDetails, mergeCardField } from "./_catalog/model-card-edits";
import {
  customModel, displayColorKey, displayColors, modelColorOverride, modelIdentityKey, parseCustomData,
  readDetails, readHexColor, serializeCustomData, storedDisplayColorKey,
  type CustomModelData, type CustomModelInput, type ModelColorOverrides, type ModelDescriptionOverride,
} from "./_catalog/model-card-records";
import type { ModelIdentity, ModelPreset } from "../../shared/catalog/model-preset-entries";
import { StorageRevisionConflict, withStorageLock } from "./storage-revision";

const customModelsKey = "wildbench-custom-models-v1";

interface CustomModelLibrary extends CustomModelData {
  error: string;
}

const emptyLibrary: CustomModelLibrary = { models: [], colors: {}, descriptions: {}, error: "" };
const events = createLibraryEvents([customModelsKey]);
subscribeCatalog(events.publish);
let cachedRaw: string | null | undefined;
let cachedLibrary = emptyLibrary;
let storageErrorLibrary: CustomModelLibrary | null = null;

export function loadCustomModels(): ModelPreset[] {
  if (typeof window === "undefined") return [];
  return parseCustomData(catalogState()?.models ?? window.localStorage.getItem(customModelsKey)).models;
}

function changeColor(colors: ModelColorOverrides, identity: ModelIdentity, color: string | null | undefined): ModelColorOverrides {
  if (color === undefined) return colors;
  const key = modelIdentityKey(identity);
  if (color !== null) return { ...colors, [key]: readHexColor(color) };
  return Object.fromEntries(Object.entries(colors).filter(([existing]) => existing !== key));
}

// Capture at the user gesture, not after an asynchronous list traversal or
// a later catalog refresh. A null anchor belongs to browser-only storage.
export function actionSource(model: ModelPreset): ActionSource | null {
  const catalog = catalogState();
  return catalog && model.id.startsWith("custom:") ? {
    library: catalog.library, id: catalog.modelId, batch: catalog.batch || undefined, baseVersion: catalog.version, cardId: model.id,
  } : null;
}

export function prepareAction(source: ActionSource | null, change: CardAction, prior?: ActionFile) {
  const live = catalogState();
  if (!source && !live) return;
  if (!source || !live || source.library !== live.library || source.id !== live.modelId ||
      (source.batch ?? "") !== live.batch) {
    throw new StorageRevisionConflict("模型卡来源已切换，未写入。请返回原库核对。");
  }
  return stageAction(source, change, prior);
}

function requireTarget(file: ActionFile | undefined, model: ModelPreset, change: CardAction) {
  if (file && (file.entry.cardId !== model.id || file.entry.change.kind !== change.kind ||
      !sameDocumentValue(file.entry.change, change) ||
      customModel({ name: model.name, provider: model.provider }).id !== model.id)) {
    throw new StorageRevisionConflict("操作与目标卡或待稿不符，未写入工作库。");
  }
}

async function updateCustomData(update: (state: CustomModelData) => CustomModelData, file?: ActionFile): Promise<ModelPreset[]> {
  if (file) {
    await commitCardAction(file, update);
    return loadCustomModels();
  }
  if (catalogState()) return changeJoinedModels(update);
  const result = await withStorageLock(customModelsKey, async (original, write) => {
    const current = parseCustomData(original);
    const next = update(current);
    if (next === current) return { models: current.models, changed: false };
    await write(serializeCustomData(next));
    return { models: next.models, changed: true };
  });
  if (result.changed) events.publish();
  return result.models;
}

export async function addCustomModel(input: CustomModelInput): Promise<ModelPreset[]> {
  const model = customModel({ ...input, details: readDetails(input.details) });
  return updateCustomData(state => {
    if (state.models.some(entry => modelIdentityKey(entry) === modelIdentityKey(model))) {
      throw new Error(`自建卡「${model.name}」已存在，请编辑已有卡片。`);
    }
    return { ...state, models: [...state.models, model], colors: changeColor(state.colors, model, input.color) };
  });
}

function storedModel(state: CustomModelData, model: ModelPreset): ModelPreset {
  const stored = state.models.find(entry => entry.id === model.id);
  if (!stored) throw new StorageRevisionConflict("这张自建模型卡已被删除或更名。请复制需要的内容，再回到列表核对。");
  return stored;
}

export async function updateCustomModel(original: ModelPreset, originalColor: string | undefined, input: CustomModelInput, file?: ActionFile): Promise<ModelPreset[]> {
  requireTarget(file, original, { kind: "edit", input });
  const draft = customModel({ ...input, details: readDetails(input.details) });
  return updateCustomData(state => {
    const current = storedModel(state, original);
    if (state.models.some(entry => entry.id !== original.id && modelIdentityKey(entry) === modelIdentityKey(draft))) {
      throw new TypeError(`同一厂商已存在「${draft.name}」，请使用不同的模型名称。`);
    }
    const details = readDetails(mergeCardDetails(original.details, draft.details, current.details));
    const storedColor = modelColorOverride(current, displayColors(state));
    const requested = input.color === undefined ? originalColor : input.color === null ? undefined : readHexColor(input.color);
    const color = mergeCardField("模型颜色", originalColor, requested, storedColor);
    const renamed = modelIdentityKey(current) !== modelIdentityKey(draft);
    const targetColor = state.colors[modelIdentityKey(draft)];
    if (renamed && targetColor && color !== targetColor) {
      throw new StorageRevisionConflict("新名称已有单独配色。请先核对该模型的颜色，或换用其他名称。");
    }
    const colors = !renamed && color === storedColor ? state.colors : changeColor(state.colors, draft, color ?? null);
    return { ...state, models: state.models.map(entry => entry.id === original.id ? { ...draft, details } : entry), colors };
  }, file);
}

export async function updateCustomModelDescription(original: ModelPreset, description: ModelDescriptionOverride,
    file?: ActionFile): Promise<void> {
  requireTarget(file, original, { kind: "text", summary: description.summary ?? "", useCase: description.useCase ?? "" });
  await updateCustomData(state => {
    const model = storedModel(state, original);
    const draft = readDetails({ ...original.details, purpose: description.useCase, description: description.summary });
    const details = readDetails(mergeCardDetails(original.details, draft, model.details));
    return { ...state, models: state.models.map(entry => entry.id === original.id ? { ...entry, details } : entry) };
  }, file);
}

export async function setModelDescriptionOverride(
  modelId: string, override: ModelDescriptionOverride | null, original: ModelDescriptionOverride | undefined,
): Promise<void> {
  if (!modelId) throw new TypeError("设置简介需要有效的模型 ID。");
  await updateCustomData(state => {
    const descriptions = { ...state.descriptions };
    const current = Object.hasOwn(descriptions, modelId) ? descriptions[modelId] : undefined;
    const next = mergeCardDescription(original, override, current);
    if (next.summary !== undefined || next.useCase !== undefined) {
      if (sameDocumentValue(next, current)) return state;
      return { ...state, descriptions: { ...descriptions, [modelId]: next } };
    }
    if (!current) return state;
    delete descriptions[modelId];
    return { ...state, descriptions };
  });
}

export async function deleteCustomModel(original: ModelPreset, file?: ActionFile): Promise<ModelPreset[]> {
  requireTarget(file, original, { kind: "remove" });
  return updateCustomData(state => {
    if (!sameDocumentValue(original, storedModel(state, original))) {
      throw new StorageRevisionConflict("其他标签页已修改这张自建卡，未移除。请取消并重新核对。");
    }
    return { ...state, models: state.models.filter(entry => entry.id !== original.id) };
  }, file);
}

export async function saveModelColor(identity: ModelPreset, color: string | null, original: string | undefined, file?: ActionFile): Promise<void> {
  requireTarget(file, identity, { kind: "color", color });
  if (!identity.name.trim() || !identity.provider.trim()) throw new TypeError("设置颜色需要有效的模型名称和厂商。");
  await updateCustomData(state => {
    if (identity.id.startsWith("custom:")) storedModel(state, identity);
    const current = modelColorOverride(identity, displayColors(state));
    const next = mergeCardField("模型颜色", original, color === null ? undefined : readHexColor(color), current);
    if (next === current) return state;
    const key = modelIdentityKey(identity);
    const customKeys = new Set(state.models.map(modelIdentityKey));
    const displayKey = displayColorKey(identity);
    const colors = customKeys.has(key) ? state.colors : Object.fromEntries(Object.entries(state.colors)
      .filter(([stored]) => customKeys.has(stored) || storedDisplayColorKey(stored) !== displayKey));
    return { ...state, colors: changeColor(colors, identity, next ?? null) };
  }, file);
}

function readLibrary(): CustomModelLibrary {
  if (typeof window === "undefined") return emptyLibrary;
  let raw: string | null;
  try {
    raw = catalogState()?.models ?? window.localStorage.getItem(customModelsKey);
  } catch (issue) {
    const message = issue instanceof Error ? issue.message : String(issue);
    const error = `无法访问本机自定义模型库：${message}`;
    if (storageErrorLibrary?.error !== error) storageErrorLibrary = { ...emptyLibrary, error };
    return storageErrorLibrary;
  }
  if (raw === cachedRaw) return cachedLibrary;
  try {
    const data = parseCustomData(raw);
    cachedLibrary = { ...data, colors: displayColors(data), error: "" };
  } catch (issue) {
    cachedLibrary = { ...emptyLibrary, error: issue instanceof Error ? issue.message : String(issue) };
  }
  cachedRaw = raw;
  return cachedLibrary;
}

export function useCustomModelLibrary(): CustomModelLibrary {
  return useSyncExternalStore(events.subscribe, readLibrary, () => emptyLibrary);
}
