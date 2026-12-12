export interface ArtworkEntry {
  name: string;
  provider: string;
  logo: number | null;
  color: string;
  cardColor?: string;
}

export interface ModelArtwork {
  logos: string[];
  entries: ArtworkEntry[];
}

function isColor(value: unknown): value is string {
  return typeof value === "string" && /^#[\da-f]{6}$/i.test(value);
}

export function readModelArtwork(value: unknown): ModelArtwork {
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
