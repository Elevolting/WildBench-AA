import type { ModelIdentity, ModelPreset } from "./model-preset-entries";

const customModelsKey = "wildbench-custom-models-v1";

function customModel({ name, provider }: ModelIdentity): ModelPreset {
  const cleanName = name.trim();
  const cleanProvider = provider.trim();
  if (!cleanName || cleanName.length > 120) throw new RangeError("模型名称须为 1 到 120 个字符。");
  if (!cleanProvider || cleanProvider.length > 60) throw new RangeError("厂商名称须为 1 到 60 个字符。");
  return { id: `custom:${JSON.stringify([cleanProvider, cleanName])}`, name: cleanName, provider: cleanProvider };
}

export function loadCustomModels(): ModelPreset[] {
  const raw = window.localStorage.getItem(customModelsKey);
  if (raw === null) return [];
  const entries: unknown = JSON.parse(raw);
  if (!Array.isArray(entries)) throw new TypeError("本机自定义模型库应包含模型条目列表。");
  return entries.map((entry: unknown, index) => {
    if (!entry || typeof entry !== "object" || !("name" in entry) || !("provider" in entry)
      || typeof entry.name !== "string" || typeof entry.provider !== "string") {
      throw new TypeError(`本机自定义模型库的第 ${index + 1} 条缺少有效的模型名称或厂商。`);
    }
    return customModel({ name: entry.name, provider: entry.provider });
  });
}

function saveCustomModels(models: ModelPreset[]): ModelPreset[] {
  window.localStorage.setItem(customModelsKey, JSON.stringify(models.map(({ name, provider }) => ({ name, provider }))));
  return models;
}

export function addCustomModel(identity: ModelIdentity): ModelPreset[] {
  const model = customModel(identity);
  const existing = loadCustomModels();
  return existing.some(({ id }) => id === model.id) ? existing : saveCustomModels([...existing, model]);
}

export function deleteCustomModel(modelId: string): ModelPreset[] {
  return saveCustomModels(loadCustomModels().filter(({ id }) => id !== modelId));
}
