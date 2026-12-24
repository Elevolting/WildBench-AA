import { useMemo } from "react";
import { useProviderLibrary } from "./custom-logos";
import { useCustomModelLibrary } from "./custom-models";
import { modelColorOverride, type ModelColorOverrides } from "./_catalog/model-card-records";
import type { ModelIdentity } from "../../shared/catalog/model-preset-entries";
import { modelBrand } from "./model-brand";

export { modelColorOverride };
export { saveModelColor } from "./custom-models";

export interface ModelColorsSnapshot {
  colors: ModelColorOverrides;
  error: string;
}

export function useModelColors(): ModelColorsSnapshot {
  const providers = useProviderLibrary();
  const { colors, error } = useCustomModelLibrary();
  // The palette also resolves publisher marks. Invalidate derived rows when the publisher library changes.
  return useMemo(() => ({ colors, error: error || providers.error }), [colors, error, providers]);
}

export function resolveModelBrandColor(model: ModelIdentity, colors: ModelColorOverrides): string {
  return modelColorOverride(model, colors) ?? modelBrand(model).color;
}
