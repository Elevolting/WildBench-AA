import { catalogDisplayName, catalogPublisherLabel } from "../../../shared/catalog/catalog-display-name";
import type { ModelIdentity } from "../../../shared/catalog/model-preset-entries";
import { modelIdentityKey, type CustomModelData, type ModelColorOverrides } from "../../../shared/model-card-records";
export * from "../../../shared/model-card-records";

export function displayColorKey(model: ModelIdentity): string {
  return modelIdentityKey({ name: catalogDisplayName(model), provider: catalogPublisherLabel(model) });
}

export function storedDisplayColorKey(key: string): string {
  // All stored keys pass readModelColors before lookup or editing.
  const [provider, name]: [string, string] = JSON.parse(key);
  return displayColorKey({ provider, name });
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
