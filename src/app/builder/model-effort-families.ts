import { MODEL_EFFORT_OPTIONS, isAstra63Family, isPresetModelEffort, modelReasoningOptions, splitModelLabel } from "./model-label";
import type { ModelIdentity, ModelPreset } from "./model-preset-entries";

function familyKey(model: ModelPreset, base: string): string {
  return model.provider.trim().toLowerCase() + "/" + base.trim().toLowerCase().replace(/[\s-]+/g, " ");
}

export function groupReasoningModels(models: readonly ModelPreset[], identityKey: (model: ModelIdentity) => string): ModelPreset[] {
  const levels = new Map<string, ModelPreset[]>();
  const bases = new Map<string, ModelPreset>();
  for (const model of models) {
    const label = splitModelLabel(model.name);
    const key = identityKey({ provider: model.provider, name: label.name });
    if (label.effort && isPresetModelEffort(label.effort, label.name)) {
      const variants = levels.get(key) ?? [];
      // Identical display tiers do not imply identical source records.
      const sameTier = label.effort.toLowerCase() === "persistent" && isAstra63Family(label.name)
        ? (item: ModelPreset) => item.id === model.id
        : (item: ModelPreset) => splitModelLabel(item.name).effort.toLowerCase() === label.effort.toLowerCase();
      if (!variants.some(sameTier)) variants.push(model);
      levels.set(key, variants);
    } else if (!label.effort) {
      const previous = bases.get(key);
      if (!previous || (!previous.details && model.details)) bases.set(key, model);
    }
  }
  const emitted = new Set<string>();
  return models.flatMap(model => {
    const label = splitModelLabel(model.name);
    const key = identityKey({ provider: model.provider, name: label.name });
    const variants = levels.get(key);
    if (!variants || (label.effort && !isPresetModelEffort(label.effort, label.name))) return [model];
    if (emitted.has(key)) return [];
    emitted.add(key);
    const parent = bases.get(key);
    const baseName = splitModelLabel(variants[0].name).name;
    const order: readonly string[] = isAstra63Family(baseName)
      ? [...new Set([...modelReasoningOptions(baseName), ...MODEL_EFFORT_OPTIONS])]
      : MODEL_EFFORT_OPTIONS;
    const options = [...variants].sort((a, b) =>
      order.findIndex(option => option.toLowerCase() === splitModelLabel(a.name).effort.toLowerCase()) -
      order.findIndex(option => option.toLowerCase() === splitModelLabel(b.name).effort.toLowerCase()));
    return [{
      ...parent, id: parent?.id ?? `effort-family:${familyKey(model, baseName)}`,
      name: parent?.name ?? baseName, provider: parent?.provider ?? model.provider,
      family: { base: parent, variants: options },
      keywords: [parent?.name, parent?.keywords, ...options.map(v => v.name)].filter(Boolean).join(" "),
    }];
  });
}
