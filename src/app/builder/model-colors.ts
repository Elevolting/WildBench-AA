import { useCustomProviders } from "./custom-logos";
import { displayColorKey, modelIdentityKey, useCustomModelLibrary, type ModelColorOverrides } from "./custom-models";
import type { ModelIdentity } from "./model-preset-entries";
import { modelBrand } from "./model-brand";

export { saveModelColor } from "./custom-models";

export interface ModelColorsSnapshot {
  colors: ModelColorOverrides;
  error: string;
}

export function useModelColors(): ModelColorsSnapshot {
  useCustomProviders();
  return useCustomModelLibrary();
}

export function modelColorOverride(model: ModelIdentity, colors: ModelColorOverrides): string | undefined {
  return colors[modelIdentityKey(model)] ?? colors[displayColorKey(model)];
}

export function resolveModelBrandColor(model: ModelIdentity, colors: ModelColorOverrides): string {
  return modelColorOverride(model, colors) ?? modelBrand(model).color;
}
