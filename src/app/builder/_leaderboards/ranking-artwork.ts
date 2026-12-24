import type { ModelArtwork } from "../../../shared/model-artwork";
import type { ModelColorOverrides } from "../_catalog/model-card-records";
import { artworkFor, savedArtwork } from "../matrix-artwork";
import { visibleBasePublishers } from "../model-base-publishers";
import { modelBrand } from "../model-brand";
import { modelColorOverride } from "../model-colors";
import type { ModelIdentity } from "../../../shared/catalog/model-preset-entries";
import { providerBrand } from "../model-ranking";

// Provider summaries and the first visible base mark use publisher-level artwork.
export function rankingPublishers(model: ModelIdentity): string[] {
  return [model.provider, ...visibleBasePublishers(model).slice(0, 1)];
}

export function rankingColorSource(
  model: ModelIdentity, artwork: ModelArtwork | undefined, modelColors: ModelColorOverrides, providerColor: string | undefined,
) {
  const saved = artworkFor(artwork, model);
  return {
    cardColor: saved ? saved.cardColor : modelColorOverride(model, modelColors),
    brandColor: providerColor ?? saved?.color,
  };
}

export function rankingFieldColor(
  model: ModelIdentity & { customColor?: string }, artwork: ModelArtwork | undefined,
  modelColors: ModelColorOverrides, providerColor: string | undefined,
): string {
  const { cardColor, brandColor } = rankingColorSource(model, artwork, modelColors, providerColor);
  return model.customColor ?? cardColor ?? brandColor ?? modelBrand(model).color;
}

export function rankingProviderColors(artwork: ModelArtwork | undefined, customColors: Record<string, string>): Record<string, string> {
  if (!artwork) return customColors;
  const providers = artwork.entries.filter(entry => !entry.name).map(entry => [entry.provider, entry.color] as const);
  return { ...Object.fromEntries(providers), ...customColors };
}

export function rankingProviderBrand(artwork: ModelArtwork | undefined, provider: string) {
  const saved = savedArtwork(artwork, { name: "", provider });
  return { ...(saved ?? providerBrand(provider)), imported: Boolean(saved) };
}
