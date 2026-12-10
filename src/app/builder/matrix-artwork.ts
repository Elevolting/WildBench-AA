import { createContext } from "react";
import { getCustomProvider } from "./custom-logos";
import { modelBrand } from "./model-brand";
import type { ModelIdentity } from "./model-preset-entries";
import { providerBrand } from "./model-ranking";

interface ArtworkEntry {
  name: string;
  provider: string;
  logo: number | null;
  color: string;
  cardColor?: string;
}

export interface MatrixArtwork {
  logos: string[];
  entries: ArtworkEntry[];
}

export const MatrixArtworkContext = createContext<MatrixArtwork | undefined>(undefined);

export function artworkFor(artwork: MatrixArtwork | undefined, model: ModelIdentity) {
  return artwork?.entries.find(entry => entry.name === model.name && entry.provider === model.provider);
}

export function localArtworkBrand<T extends { logo: string | null; color: string }>(
  artwork: MatrixArtwork | undefined, model: ModelIdentity, fallback: T,
): T {
  const entry = artworkFor(artwork, model);
  if (!entry || !artwork) return fallback;
  return { ...fallback, logo: entry.logo === null ? null : artwork.logos[entry.logo], color: entry.color };
}

export function collectMatrixArtwork(
  models: readonly ModelIdentity[], current: MatrixArtwork | undefined,
  cardColorFor: (model: ModelIdentity) => string | undefined, upstreamsFor: (model: ModelIdentity) => string[],
): MatrixArtwork {
  const entries: ArtworkEntry[] = [];
  const logos: string[] = [];
  const seen = new Set<string>();
  const sources = models.flatMap(model => [model, ...upstreamsFor(model).map(provider => ({ name: "", provider }))]);
  for (const model of sources) {
    const key = JSON.stringify([model.provider, model.name]);
    if (seen.has(key)) continue;
    seen.add(key);
    const saved = artworkFor(current, model);
    const brand = model.name ? modelBrand(model) : { ...providerBrand(model.provider), mark: model.provider };
    const cardColor = saved ? saved.cardColor : cardColorFor(model);
    if (!saved && !cardColor && ![model.name, model.provider, brand.mark].some(name => name && getCustomProvider(name))) continue;
    const resolved = localArtworkBrand(current, model, brand);
    const image = resolved.logo;
    if (image && !logos.includes(image)) logos.push(image);
    entries.push({ name: model.name, provider: model.provider, color: resolved.color, logo: image ? logos.indexOf(image) : null,
      ...(cardColor ? { cardColor } : {}) });
  }
  return { logos, entries };
}

function isColor(value: unknown): value is string {
  return typeof value === "string" && /^#[\da-f]{6}$/i.test(value);
}

export function readMatrixArtwork(value: unknown): MatrixArtwork {
  if (!value || typeof value !== "object" || !("logos" in value) || !Array.isArray(value.logos) ||
      !("entries" in value) || !Array.isArray(value.entries)) throw new TypeError("作品素材缺少图标或配色清单。");
  const logos = value.logos.map((logo: unknown, index) => {
    if (typeof logo !== "string" || !/^(?:data:image\/[\w.+-]+;base64,[a-z0-9+/]+={0,2}|\/img\/builder-providers\/(?:[\w-]+\/)*[\w.-]+\.(?:svg|png|webp|avif|jpe?g|gif))$/i.test(logo)) {
      throw new TypeError(`作品的第 ${index + 1} 个图标须为内嵌图片或内置厂商图标。`);
    }
    return logo;
  });
  const seen = new Set<string>();
  const entries = value.entries.map((entry: unknown, index) => {
    if (!entry || typeof entry !== "object" || !("name" in entry) || typeof entry.name !== "string" ||
        !("provider" in entry) || typeof entry.provider !== "string" || !entry.provider.trim() ||
        !("color" in entry) || !isColor(entry.color) || !("logo" in entry) ||
        !(entry.logo === null || (typeof entry.logo === "number" && Number.isInteger(entry.logo) && entry.logo >= 0 && entry.logo < logos.length)) ||
        ("cardColor" in entry && !isColor(entry.cardColor))) throw new TypeError(`作品的第 ${index + 1} 项模型素材无效。`);
    const key = JSON.stringify([entry.provider, entry.name]);
    if (seen.has(key)) throw new TypeError(`作品中「${entry.provider} / ${entry.name}」的素材重复。`);
    seen.add(key);
    return { name: entry.name, provider: entry.provider, color: entry.color, logo: entry.logo,
      ...("cardColor" in entry && isColor(entry.cardColor) ? { cardColor: entry.cardColor } : {}) };
  });
  return { logos, entries };
}

export async function checkArtworkImages(artwork: MatrixArtwork): Promise<void> {
  await Promise.all(artwork.logos.map(async (source, index) => {
    const image = new Image();
    image.src = source;
    try { await image.decode(); }
    catch (cause) { throw new TypeError(`作品的第 ${index + 1} 个图标无法解码，请检查图片文件。`, { cause }); }
  }));
}
