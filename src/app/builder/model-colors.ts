import { useCustomProviders } from "./custom-logos";
import { modelIdentityKey, useCustomModelLibrary, type ModelColorOverrides } from "./custom-models";
import type { ModelIdentity } from "./model-preset-entries";
import { providerBrand } from "./model-ranking";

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
  return colors[modelIdentityKey(model)];
}

export function resolveModelBrandColor(model: ModelIdentity, colors: ModelColorOverrides): string {
  return modelColorOverride(model, colors) ?? providerBrand(model.provider).color;
}
