import { catalogDisplayName, catalogPublisherLabel } from "../catalog-display-name";
import type { ModelCardDetails, ModelIdentity, ModelPreset } from "../model-preset-entries";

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

export interface CustomModelData {
  models: ModelPreset[];
  colors: ModelColorOverrides;
  descriptions: ModelDescriptionOverrides;
}

function readOptionalText(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new TypeError(`${label}须为文字。`);
  return value.trim() || undefined;
}

export function readDetails(value: unknown): ModelCardDetails | undefined {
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

export function customModel({ name, provider, details }: CustomModelInput): ModelPreset {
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

export function storedDisplayColorKey(key: string): string {
  // All stored keys pass readModelColors before lookup or editing.
  const [provider, name]: [string, string] = JSON.parse(key);
  return displayColorKey({ provider, name });
}

export function readHexColor(value: unknown): string {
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
  if (value === undefined) return {};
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

export function parseCustomData(raw: string | null): CustomModelData {
  if (raw === null) return { models: [], colors: {}, descriptions: {} };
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

export function displayColors(data: CustomModelData): ModelColorOverrides {
  const customKeys = new Set(data.models.map(modelIdentityKey));
  const display: Record<string, string> = {};
  for (const [key, color] of Object.entries(data.colors)) {
    if (!customKeys.has(key)) display[storedDisplayColorKey(key)] = color;
  }
  return { ...display, ...data.colors };
}

export function modelColorOverride(model: ModelIdentity, colors: ModelColorOverrides): string | undefined {
  return colors[modelIdentityKey(model)] ?? colors[displayColorKey(model)];
}

export function serializeCustomData(data: CustomModelData): string {
  const models = data.models.map(({ name, provider, details }) => ({ name, provider, details }));
  return JSON.stringify({ models, colors: data.colors, descriptions: data.descriptions });
}
