import { createContext } from "react";
import type { ArtworkEntry, ModelArtwork as MatrixArtwork } from "../../shared/model-artwork";
import { getCustomProvider } from "./custom-logos";
import { modelBrand } from "./model-brand";
import type { ModelIdentity } from "../../shared/catalog/model-preset-entries";
import { providerBrand } from "./model-ranking";

export { readModelArtwork as readMatrixArtwork, type ModelArtwork as MatrixArtwork } from "../../shared/model-artwork";

export const MatrixArtworkContext = createContext<MatrixArtwork | undefined>(undefined);

export function artworkFor(artwork: MatrixArtwork | undefined, model: ModelIdentity) {
  return artwork?.entries.find(entry => entry.name === model.name && entry.provider === model.provider);
}

interface ArtworkSource {
  logo: string | null;
  color: string;
  cardColor?: string;
}

export function savedArtwork(artwork: MatrixArtwork | undefined, model: ModelIdentity): ArtworkSource | undefined {
  const entry = artworkFor(artwork, model);
  if (!entry || !artwork) return undefined;
  return { color: entry.color, logo: entry.logo === null ? null : artwork.logos[entry.logo], cardColor: entry.cardColor };
}

export function localArtworkBrand<T extends { logo: string | null; color: string }>(
  artwork: MatrixArtwork | undefined, model: ModelIdentity, fallback: T,
): T {
  const saved = savedArtwork(artwork, model);
  return saved ? { ...fallback, logo: saved.logo, color: saved.color } : fallback;
}

function assembleArtwork(
  models: readonly ModelIdentity[], upstreamsFor: (model: ModelIdentity) => string[],
  sourceFor: (model: ModelIdentity) => ArtworkSource | undefined,
): MatrixArtwork {
  const entries: ArtworkEntry[] = [];
  const logos: string[] = [];
  const seen = new Set<string>();
  const sources = models.flatMap(model => [model, ...upstreamsFor(model).map(provider => ({ name: "", provider }))]);
  for (const model of sources) {
    const key = JSON.stringify([model.provider, model.name]);
    if (seen.has(key)) continue;
    seen.add(key);
    const resolved = sourceFor(model);
    if (!resolved) continue;
    const { logo: image, cardColor } = resolved;
    if (image && !logos.includes(image)) logos.push(image);
    entries.push({ name: model.name, provider: model.provider, color: resolved.color, logo: image ? logos.indexOf(image) : null,
      ...(cardColor ? { cardColor } : {}) });
  }
  return { logos, entries };
}

export function selectArtwork(
  models: readonly ModelIdentity[], artwork: MatrixArtwork, upstreamsFor: (model: ModelIdentity) => string[],
): MatrixArtwork {
  return assembleArtwork(models, upstreamsFor, model => savedArtwork(artwork, model));
}

export function collectMatrixArtwork(
  models: readonly ModelIdentity[], current: MatrixArtwork | undefined,
  cardColorFor: (model: ModelIdentity) => string | undefined, upstreamsFor: (model: ModelIdentity) => string[],
): MatrixArtwork {
  return assembleArtwork(models, upstreamsFor, model => {
    const saved = savedArtwork(current, model);
    if (saved) return saved;
    const brand = model.name ? modelBrand(model) : { ...providerBrand(model.provider), mark: model.provider };
    const cardColor = cardColorFor(model);
    if (!cardColor && ![model.name, model.provider, brand.mark].some(name => name && getCustomProvider(name))) return undefined;
    return { ...brand, cardColor };
  });
}

export async function checkArtworkImages(artwork: MatrixArtwork): Promise<void> {
  await Promise.all(artwork.logos.map(async (source, index) => {
    const image = new Image();
    image.src = source;
    try { await image.decode(); }
    catch (cause) { throw new TypeError(`作品的第 ${index + 1} 个图标无法解码，请检查图片文件。`, { cause }); }
  }));
}
