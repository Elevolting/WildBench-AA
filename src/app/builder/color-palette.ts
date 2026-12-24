import { modelBrand } from "./model-brand";

import type { ColorPaletteMode } from "../../shared/matrix-document";
export type { ColorPaletteMode } from "../../shared/matrix-document";

// High-distinction editorial palette designed to keep adjacent bars legible in both light and dark themes.
export const DISTINCT_PALETTE: readonly string[] = [
  "#7C3AED", // Violet
  "#2563EB", // Royal Blue
  "#059669", // Emerald
  "#EA580C", // Vivid Orange
  "#DB2777", // Rose
  "#0891B2", // Cyan
  "#CA8A04", // Amber Gold
  "#4F46E5", // Indigo
  "#16A34A", // Green
  "#DC2626", // Crimson
  "#9333EA", // Purple
  "#0284C7", // Sky
  "#D97706", // Ochre
  "#0D9488", // Teal
  "#E11D48", // Ruby
  "#65A30D", // Lime
];

export interface ColorTarget {
  name: string;
  provider: string;
  colorKey?: string;
  cardColor?: string;
  brandColor?: string;
}

export function isNearBlackHex(hex: string): boolean {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length !== 6) return false;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return false;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < 42;
}

export function resolveModelColor(
  item: ColorTarget,
  index: number,
  mode: ColorPaletteMode,
  modelColorOverrides: Record<string, string>,
  providerColorOverrides: Record<string, string>,
  protagonistNames: readonly string[],
  dark: boolean,
): string {
  const key = item.colorKey ?? item.name;
  const explicit = modelColorOverrides[key];
  if (explicit) return explicit;

  const neutral = dark ? "#475569" : "#CBD5E1";
  if (mode === "duo") {
    if (key === protagonistNames[0]) return "#2563EB";
    if (key === protagonistNames[1]) return "#059669";
    return neutral;
  }

  if (mode === "protagonist" || mode === "protagonist-brand") {
    const isHero = protagonistNames.length > 0 ? protagonistNames.includes(key) : index === 0;
    if (!isHero) return neutral;
    if (mode === "protagonist") return "#7C3AED";
  }

  if (mode === "distinct") {
    return DISTINCT_PALETTE[index % DISTINCT_PALETTE.length];
  }

  if (item.cardColor) return item.cardColor;
  const brand = modelBrand(item);
  const base = item.brandColor ?? providerColorOverrides[item.provider] ?? providerColorOverrides[brand.colorProvider] ?? brand.color;
  if (dark && isNearBlackHex(base)) return "#94A3B8";
  return base;
}

export function resolveModelColorList(
  items: readonly ColorTarget[],
  mode: ColorPaletteMode,
  modelColorOverrides: Record<string, string>,
  providerColorOverrides: Record<string, string>,
  protagonistNames: readonly string[],
  dark: boolean,
): string[] {
  return items.map((item, index) =>
    resolveModelColor(item, index, mode, modelColorOverrides, providerColorOverrides, protagonistNames, dark),
  );
}
