import { useSyncExternalStore } from "react";
import { catalogDisplayName, catalogPublisherLabel } from "./catalog-display-name";
import type { ModelCardDetails, ModelIdentity, ModelPreset } from "./model-preset-entries";

const customModelsKey = "wildbench-custom-models-v1";

export interface CustomModelInput extends ModelIdentity {
  details?: ModelCardDetails;
  color?: string | null;
}

export type ModelColorOverrides = Readonly<Record<string, string>>;

export interface ModelDescriptionOverride {
  summary?: string;
  useCase?: string;
}

export type ModelDescriptionOverrides = Readonly<Partial<Record<string, ModelDescriptionOverride>>>;

interface CustomModelData {
  models: ModelPreset[];
  colors: ModelColorOverrides;
  descriptions: ModelDescriptionOverrides;
}

interface CustomModelLibrary extends CustomModelData {
  error: string;
}

const emptyLibrary: CustomModelLibrary = { models: [], colors: {}, descriptions: {}, error: "" };
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedLibrary = emptyLibrary;
let storageErrorLibrary: CustomModelLibrary | null = null;

function readOptionalText(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new TypeError(`${label}须为文字。`);
  return value.trim() || undefined;
}

function readDetails(value: unknown): ModelCardDetails | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("模型卡资料须为对象。");
  }
  const version = readOptionalText("version" in value ? value.version : undefined, "版本");
  const purpose = readOptionalText("purpose" in value ? value.purpose : undefined, "用途");
  const description = readOptionalText("description" in value ? value.description : undefined, "描述");
  const sourceUrl = readOptionalText("sourceUrl" in value ? value.sourceUrl : undefined, "来源链接");
  if (sourceUrl && (!/^https?:\/\//i.test(sourceUrl) || !URL.canParse(sourceUrl))) {
    throw new TypeError("来源链接须为完整的 HTTP(S) 地址，例如 https://example.com/model。");
  }
  const sourceKind = "sourceKind" in value ? value.sourceKind : undefined;
  if (sourceKind !== undefined && sourceKind !== "first-party" && sourceKind !== "reference") {
    throw new TypeError("模型卡来源类别无效。");
  }
  if (sourceKind !== undefined && sourceUrl === undefined) {
    throw new TypeError("标记模型卡来源类别时须提供来源链接。");
  }
  if (version === undefined && purpose === undefined && description === undefined && sourceUrl === undefined) return undefined;
  return { version, purpose, description, sourceUrl, sourceKind };
}

function customModel({ name, provider, details }: CustomModelInput): ModelPreset {
  const cleanName = name.trim();
  const cleanProvider = provider.trim();
  if (!cleanName || cleanName.length > 120) throw new RangeError("模型名称须为 1 到 120 个字符。");
  if (!cleanProvider || cleanProvider.length > 60) throw new RangeError("厂商名称须为 1 到 60 个字符。");
  const model = { id: `custom:${JSON.stringify([cleanProvider, cleanName])}`, name: cleanName, provider: cleanProvider };
  return details === undefined ? model : { ...model, details };
}

export function modelIdentityKey({ name, provider }: ModelIdentity): string {
  return JSON.stringify([provider.trim().toLowerCase(), name.trim().toLowerCase()]);
}

export function displayColorKey(model: ModelIdentity): string {
  return modelIdentityKey({ name: catalogDisplayName(model), provider: catalogPublisherLabel(model) });
}

function storedDisplayColorKey(key: string): string {
  // All stored keys pass readModelColors before lookup or editing.
  const [provider, name]: [string, string] = JSON.parse(key);
  return displayColorKey({ provider, name });
}

function readHexColor(value: unknown): string {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw new TypeError("模型颜色须为六位 Hex，例如 #2563EB。");
  }
  return value.toUpperCase();
}

function readModelColors(value: unknown): ModelColorOverrides {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("本机模型颜色应为颜色映射。");
  return Object.fromEntries(Object.entries(value).map(([key, color]) => {
    const identity: unknown = JSON.parse(key);
    if (!Array.isArray(identity) || identity.length !== 2 ||
      typeof identity[0] !== "string" || !identity[0] || typeof identity[1] !== "string" || !identity[1] ||
      modelIdentityKey({ provider: identity[0], name: identity[1] }) !== key) {
      throw new TypeError(`模型颜色的身份无效：${key}。`);
    }
    return [key, readHexColor(color)];
  }));
}

function readDescriptionOverrides(value: unknown): ModelDescriptionOverrides {
  if (value === undefined) return emptyLibrary.descriptions;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("本机模型简介应为按模型 ID 保存的对象。");
  }
  return Object.fromEntries(Object.entries(value).map(([id, entry]: [string, unknown]) => {
    if (!id || !entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new TypeError(`模型「${id}」的简介记录无效。`);
    }
    const summary = "summary" in entry ? entry.summary : undefined;
    const useCase = "useCase" in entry ? entry.useCase : undefined;
    if ((summary !== undefined && typeof summary !== "string") || (useCase !== undefined && typeof useCase !== "string")) {
      throw new TypeError(`模型「${id}」的用途和简介须为文字。`);
    }
    return [id, { summary: summary?.trim(), useCase: useCase?.trim() }];
  }));
}

export function modelDescription(model: ModelPreset, override: ModelDescriptionOverride | undefined): ModelDescriptionOverride {
  return {
    summary: override?.summary ?? model.details?.description ?? model.note,
    useCase: override?.useCase ?? model.details?.purpose,
  };
}

function parseCustomData(raw: string | null): CustomModelData {
  if (raw === null) return emptyLibrary;
  let entries: unknown;
  try {
    entries = JSON.parse(raw);
  } catch (cause) {
    throw new SyntaxError("本机自定义模型库的 JSON 无法读取，原始记录尚未改写。", { cause });
  }
  const legacy = Array.isArray(entries);
  const data = entries && typeof entries === "object" && "models" in entries && "colors" in entries ? entries : null;
  const modelEntries = legacy ? entries : data?.models;
  if (!Array.isArray(modelEntries)) throw new TypeError("本机自定义模型库应包含模型条目列表。");
  const colors = legacy ? {} : readModelColors(data?.colors);
  const descriptions = readDescriptionOverrides(data && "descriptions" in data ? data.descriptions : undefined);
  const identities = new Set<string>();
  const models = modelEntries.map((entry: unknown, index) => {
    if (!entry || typeof entry !== "object" || !("name" in entry) || !("provider" in entry)
      || typeof entry.name !== "string" || typeof entry.provider !== "string") {
      throw new TypeError(`本机自定义模型库的第 ${index + 1} 条缺少有效的模型名称或厂商。`);
    }
    try {
      const model = customModel({
        name: entry.name,
        provider: entry.provider,
        details: readDetails("details" in entry ? entry.details : undefined),
      });
      const key = modelIdentityKey(model);
      if (identities.has(key)) throw new TypeError(`「${model.provider}」已有同名模型卡。`);
      identities.add(key);
      return model;
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause;
      throw new TypeError(`本机自定义模型库的第 ${index + 1} 条「${entry.name}」无法读取：${cause.message}`, { cause });
    }
  });
  return { models, colors, descriptions };
}

export function loadCustomModels(): ModelPreset[] {
  if (typeof window === "undefined") return [];
  return parseCustomData(window.localStorage.getItem(customModelsKey)).models;
}

function changeColor(colors: ModelColorOverrides, identity: ModelIdentity, color: string | null | undefined): ModelColorOverrides {
  if (color === undefined) return colors;
  const key = modelIdentityKey(identity);
  if (color !== null) return { ...colors, [key]: readHexColor(color) };
  return Object.fromEntries(Object.entries(colors).filter(([existing]) => existing !== key));
}

function updateCustomData(update: (state: CustomModelData) => CustomModelData): Promise<ModelPreset[]> {
  if (typeof window === "undefined" || !window.navigator.locks) return Promise.reject(new Error("浏览器未提供模型卡存储锁。请通过 localhost 或 HTTPS 打开工作台。"));
  return navigator.locks.request(customModelsKey, () => {
    const current = parseCustomData(window.localStorage.getItem(customModelsKey));
    const next = update(current);
    if (next === current) return current.models;
    const raw = JSON.stringify({ ...next, models: next.models.map(({ name, provider, details }) => ({ name, provider, details })) });
    window.localStorage.setItem(customModelsKey, raw);
    listeners.forEach(listener => listener());
    return next.models;
  });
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

export async function updateCustomModel(modelId: string, input: CustomModelInput): Promise<ModelPreset[]> {
  const model = customModel({ ...input, details: readDetails(input.details) });
  return updateCustomData(state => {
    if (!state.models.some(({ id }) => id === modelId)) throw new Error("要编辑的自建模型卡已不存在，请重新选择。");
    if (state.models.some(entry => entry.id !== modelId && modelIdentityKey(entry) === modelIdentityKey(model))) {
      throw new TypeError(`同一厂商已存在「${model.name}」，请使用不同的模型名称。`);
    }
    return { ...state, models: state.models.map(entry => entry.id === modelId ? model : entry), colors: changeColor(state.colors, model, input.color) };
  });
}

export async function updateCustomModelDescription(modelId: string, description: ModelDescriptionOverride): Promise<void> {
  await updateCustomData(state => {
    const model = state.models.find(({ id }) => id === modelId);
    if (!model) throw new Error("要编辑简介的自建模型卡已不存在，请重新选择。");
    const details = readDetails({ ...model.details, purpose: description.useCase, description: description.summary });
    return { ...state, models: state.models.map(entry => entry.id === modelId ? { ...entry, details } : entry) };
  });
}

export async function setModelDescriptionOverride(modelId: string, override: ModelDescriptionOverride | null): Promise<void> {
  if (!modelId) throw new TypeError("设置简介需要有效的模型 ID。");
  await updateCustomData(state => {
    const descriptions = { ...state.descriptions };
    if (override) {
      const { summary, useCase } = override;
      const next = { summary: summary?.trim(), useCase: useCase?.trim() };
      return { ...state, descriptions: { ...descriptions, [modelId]: next } };
    }
    if (!Object.hasOwn(descriptions, modelId)) return state;
    delete descriptions[modelId];
    return { ...state, descriptions };
  });
}

export function deleteCustomModel(modelId: string): Promise<ModelPreset[]> {
  return updateCustomData(state => ({ ...state, models: state.models.filter(({ id }) => id !== modelId) }));
}

export async function saveModelColor(identity: ModelIdentity, color: string | null): Promise<void> {
  if (!identity.name.trim() || !identity.provider.trim()) throw new TypeError("设置颜色需要有效的模型名称和厂商。");
  await updateCustomData(state => {
    const key = modelIdentityKey(identity);
    const customKeys = new Set(state.models.map(modelIdentityKey));
    const displayKey = displayColorKey(identity);
    const colors = customKeys.has(key) ? state.colors : Object.fromEntries(Object.entries(state.colors)
      .filter(([stored]) => customKeys.has(stored) || storedDisplayColorKey(stored) !== displayKey));
    return { ...state, colors: changeColor(colors, identity, color) };
  });
}

function readLibrary(): CustomModelLibrary {
  if (typeof window === "undefined") return emptyLibrary;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(customModelsKey);
  } catch (issue) {
    const message = issue instanceof Error ? issue.message : String(issue);
    const error = `无法访问本机自定义模型库：${message}`;
    if (storageErrorLibrary?.error !== error) storageErrorLibrary = { ...emptyLibrary, error };
    return storageErrorLibrary;
  }
  if (raw === cachedRaw) return cachedLibrary;
  try {
    const data = parseCustomData(raw);
    const customKeys = new Set(data.models.map(modelIdentityKey));
    const displayColors: Record<string, string> = {};
    for (const [key, color] of Object.entries(data.colors)) {
      if (customKeys.has(key)) continue;
      displayColors[storedDisplayColorKey(key)] = color;
    }
    cachedLibrary = { ...data, colors: { ...displayColors, ...data.colors }, error: "" };
  } catch (issue) {
    cachedLibrary = { ...emptyLibrary, error: issue instanceof Error ? issue.message : String(issue) };
  }
  cachedRaw = raw;
  return cachedLibrary;
}

function subscribeCustomModels(listener: () => void): () => void {
  function handleStorage(event: StorageEvent): void {
    if (event.key === null || event.key === customModelsKey) listener();
  }
  listeners.add(listener);
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

export function useCustomModelLibrary(): CustomModelLibrary {
  return useSyncExternalStore(subscribeCustomModels, readLibrary, () => emptyLibrary);
}
