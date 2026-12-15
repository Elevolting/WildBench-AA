import { chartSurfaceTokens, type ChartSurfaceTokens } from "./chart-theme";
import type { FigureMode } from "./figure-scope";
import type { StudioPreviewView } from "../../shared/ranking";
import { markContrast } from "./chart-library/chart-bar-fill";
import type { CSSProperties } from "react";
import { paints, resolveFigure, type FigureStyle } from "../../shared/figure-style";
import { rankingThemes } from "../../shared/ranking-presentation";

function luminance(hex: string) {
  const channel = (index: number) => {
    const level = parseInt(hex.slice(index, index + 2), 16) / 255;
    return level <= 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function figureDark(style?: FigureStyle, fallback = false) {
  return style && paints(style, "background") ? luminance(style.background) < 0.179 : fallback;
}

/** Never change an author's swatch. If a label would disappear, use the work's ink or black/white. */
export function figureInk(style: FigureStyle, requested: string) {
  const page = luminance(style.background) + 0.05;
  for (const choice of [requested, style.text]) {
    const text = luminance(choice) + 0.05;
    if (Math.max(text, page) / Math.min(text, page) >= 4.5) return choice;
  }
  return luminance(style.background) < 0.179 ? "#ffffff" : "#000000";
}

/** Preserve AA's off-black when it is readable. In the narrow interval
 * where neither AA ink nor white can reach 4.5:1, true black can. */
export function insideLabelColor(fill: string, authored = true): string {
  // Unstyled legacy charts keep their original contrast policy and pixels.
  if (!authored) return luminance(fill) > 0.62 ? "#111214" : "#ffffff";
  if (markContrast("#ffffff", fill) >= 4.5) return "#ffffff";
  return markContrast("#111214", fill) >= 4.5 ? "#111214" : "#000000";
}

/** Only outline low-contrast marks. Use the adjacent surface (track, not
 * canvas) to select the edge; never recolor or enlarge a zero-length bar. */
export function figureEdge(style?: FigureStyle, fill?: string, surface = style?.background) {
  if (!style || !fill || !surface || !(markContrast(fill, surface) < 3)) return;
  if (markContrast(style.text, surface) >= 4.5) return style.text;
  return luminance(surface) < 0.179 ? "#ffffff" : "#000000";
}

export function insetEdge(edge: string | undefined) {
  return edge ? `inset 0 0 0 1px ${edge}` : undefined;
}

export function tint(color: string, background: string, amount: number) {
  const channel = (at: number) => parseInt(color.slice(at, at + 2), 16) * amount +
    parseInt(background.slice(at, at + 2), 16) * (1 - amount);
  return "#" + [1, 3, 5].map(at => Math.round(channel(at)).toString(16).padStart(2, "0")).join("");
}

/** Opacity encodes component order. Use the resulting print color, not
 * the opaque model swatch, for contrast checks. Never extend a segment. */
export function stackSegmentPaint(style: FigureStyle, fill: string, base: string, opacity: number, height: number) {
  const background = tint(fill, base, opacity);
  return {
    background,
    label: insideLabelColor(background),
    edge: height >= 3 ? figureEdge(style, background, base) : undefined,
  };
}

/** An authored canvas is independent of both the surrounding UI and the older
 * work theme. Preview components using hard-coded light tokens must not leak
 * dark text onto a dark image when switching chart types (or vice versa). */
export function figureSurface(dark: boolean, style?: FigureStyle): ChartSurfaceTokens {
  const base = chartSurfaceTokens(figureDark(style, dark));
  if (!style || (!paints(style, "background") && !paints(style, "text") && !paints(style, "grid"))) return base;
  if (!paints(style, "background") && !paints(style, "text")) return { ...base, grid: style.grid, border: style.grid };
  const ink = figureInk(style, style.text);
  const surface = style.background;
  const wash = tint(ink, surface, 0.045);
  const subtleSurface = markContrast(ink, wash) >= 4.5 ? wash : surface;
  const secondary = (amount: number) => {
    const shade = tint(ink, surface, amount);
    return markContrast(shade, subtleSurface) >= 4.5 && markContrast(shade, surface) >= 4.5 ? shade : ink;
  };
  return { ...base, surface, subtleSurface, ink, inkSecondary: secondary(.86), muted: secondary(.73),
    border: paints(style, "grid") ? style.grid : base.border, grid: paints(style, "grid") ? style.grid : base.grid,
    baseline: secondary(.65) };
}

const fonts = {
  aa: ['"WildBench Display", "Noto Serif SC Variable", Georgia, serif', '"WildBench Sans", "Noto Sans SC", system-ui, sans-serif'],
  editorial: ['"Newsreader Variable", "Noto Serif SC Variable", Georgia, serif'],
  sans: ['"Inter Variable", "Noto Sans SC", system-ui, sans-serif'],
};

type StudioTheme = typeof rankingThemes[number]["id"];
/** Values for the inspector and the rendering copy only. Geometry with an
 * automatic default continues to be measured by each plot, not fixed here. */
export function studioFigureDefaults(theme: StudioTheme) {
  const skin = rankingThemes.find(item => item.id === theme) ?? rankingThemes[0];
  const tokens = chartSurfaceTokens(theme === "dark");
  return { background: skin.bg, accent: skin.accent, text: theme === "warm" ? "#1c1917" : tokens.ink,
    grid: tokens.grid, positive: tokens.positive, neutral: tokens.muted, negative: tokens.negative,
    distribution: theme === "dark" ? "#a78bfa" : "#8842fd" };
}

export function studioFigure(style: FigureStyle | undefined, theme: StudioTheme) {
  return resolveFigure(style, studioFigureDefaults(theme));
}

/** Scope the paint to the one image, never the workspace, global model colors or error tokens. */
export function figureCardStyle(style?: FigureStyle): CSSProperties | undefined {
  if (!style) return;
  const [heading, body = heading] = fonts[style.font];
  const ink = figureInk(style, style.text);
  // A readable paper/ink pair may fail on a tinted cell (e.g. missing
  // values). Check exactly the sRGB bytes we paint, not the original sheet.
  const wash = (amount: number) => {
    const shade = tint(ink, style.background, amount);
    return markContrast(ink, shade) >= 4.5 ? shade : style.background;
  };
  const canvas = paints(style, "background");
  return {
    ...((canvas || paints(style, "text")) && {
      "--ink": ink, "--ink-secondary": ink, "--muted": ink,
      "--catalog-monogram-ink": ink, color: ink,
    }),
    ...(paints(style, "grid") && { "--line": style.grid, "--soft-line": style.grid }),
    ...(paints(style, "accent") && { "--accent": style.accent }),
    ...(canvas && {
      "--surface": style.background, "--surface-subtle": wash(.04), "--control": wash(.07), "--control-hover": wash(.12),
      "--svg-logo-backplate": figureDark(style) ? "#f5f7fa" : "transparent",
      backgroundColor: style.background, colorScheme: figureDark(style) ? "dark" : "light",
    }),
    ...(paints(style, "font") && { "--heading-face": heading, "--body-face": body, fontFamily: body }),
    ...(paints(style, "fontSize") && { "--figure-size": `${style.fontSize}px`, fontSize: style.fontSize }),
    ...(paints(style, "fontWeight") && { "--figure-weight": style.fontWeight, fontWeight: style.fontWeight }),
  } as CSSProperties;
}

/** Individual models have independent marks on these views. A vendor
 * aggregate, distribution bucket or budget step is not a single model; the
 * gap view reserves the measured bar for its sign-specific color instead. */
export function rankingPaint(view: StudioPreviewView) {
  if (view === "provider" || view === "distribution" || view === "budget") return "aggregate";
  return view === "gap" ? "marker" : "series";
}

export function rankingFigureMode(view: StudioPreviewView, orientation: "horizontal" | "vertical"): FigureMode {
  if (view === "gap" || view === "distribution") return view;
  if (view === "index") return orientation === "horizontal" ? "horizontal" : "bars";
  return rankingPaint(view) === "series" ? "palette" : view === "budget" ? "ink" : "plain";
}

/** Use the complete work ID set, not a sorted/filtered view, to assign reusable palette slots. */
function rowKeys(ids: readonly (string | undefined)[]) {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))].sort();
}

export function figureRows(style: FigureStyle, ids: readonly (string | undefined)[]) {
  const all = rowKeys(ids);
  const colors = new Map(all.map((id, i) => [id, style.palette[i % style.palette.length]]));
  return { colors, single: new Map(style.rowColors?.map(item => [item.id, item.color])) };
}

// Placeholders keep their place, but must not promise a visible change.
// A row's explicit style overrides its old row color, which in turn beats
// the shared palette. Grouping by a color string would merge equal slots.
export function figureRowSlots(style: FigureStyle, rows: readonly {
  id: string; label: string; pinnedColor?: string | null; offPlot?: string;
}[]) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const custom = new Set(style.rowColors?.map(row => row.id));
  const targets = style.palette.map(() => ({
    active: [] as string[], pinned: [] as string[], hidden: [] as string[],
  }));
  rowKeys([...byId.keys()]).forEach((id, i) => {
    const row = byId.get(id)!;
    const slot = targets[i % targets.length];
    const key = row.offPlot ? "hidden" : row.pinnedColor || custom.has(id) ? "pinned" : "active";
    slot[key].push(row.label || "未命名行");
  });
  const names = (list: string[]) => list.length > 2 ? list[0] + " 等 " + list.length + " 行" : list.join("、");
  return targets.map(({ active, pinned, hidden }) => [
    names(active),
    pinned.length ? names(pinned) + "（已单独设色）" : "",
    hidden.length ? names(hidden) + "（未显示）" : "",
  ].filter(Boolean).join("；") || "本图未分配，可留给其他作品");
}
