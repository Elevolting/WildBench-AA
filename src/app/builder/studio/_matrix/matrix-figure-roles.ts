import { figureSurface, studioFigure, studioFigureDefaults, tint } from "../../figure-paint";
import { scopedFigure, type FigureMode } from "../../figure-scope";
import type { MatrixAppearance } from "../../../../shared/matrix-document";
import type { MatrixPresentation } from "../../../../shared/matrix-presentation";

export const rankRoles = ["第 1 名", "第 2–3 名", "第 4 名起", "参评未测", "未参评"] as const;
export const rankColors = ["#6d28d9", "#a78bfa", "#c4b5fd", "#64748b", "#e2e8f0"] as const;
export const coverageRoles = ["已测（含 0 分）", "参评未测", "未参评"] as const;

export function matrixFigureMode(view: MatrixPresentation["viewMode"], count: number): FigureMode {
  if (view === "weight-sensitivity") return "ink";
  if (view === "coverage" || view === "rank-distribution") return "palette";
  if (view === "weighted-bar") return count > 8 ? "horizontal" : "bars";
  return "matrix";
}

/** Source-row positions, never displayed ranks or labels. Only the editor
 * projects this set; hidden rows still own their original palette slots. */
export function matrixMarkerRows(
  view: MatrixPresentation["viewMode"], visible: readonly number[],
  { baselineIndex, waterfallPair, radarRows }: Pick<MatrixAppearance, "baselineIndex" | "waterfallPair" | "radarRows">,
  ranked: readonly { originalIndex: number }[],
): ReadonlySet<number> {
  if (view === "delta") {
    const base = baselineIndex === undefined ? visible[0] : baselineIndex;
    return new Set(base === null || !visible.includes(base) ? [] : visible.filter(i => i !== base));
  }
  if (view === "waterfall") {
    const [a, b] = waterfallPair ?? visible;
    return new Set(a == null || b == null || !visible.includes(a) || !visible.includes(b) ? [] : [a, b]);
  }
  if (view === "radar") return new Set(visible.filter(i => radarRows ? radarRows.includes(i) : i < 5));
  if (view === "weighted-bar") return new Set(ranked.map(row => visible[row.originalIndex]));
  return new Set(visible);
}

export function matrixDisplayStyle(presentation: MatrixPresentation, count: number) {
  const mode = matrixFigureMode(presentation.viewMode, count);
  return scopedFigure(mode, presentation.figureStyle, mode !== "palette");
}

// These plots encode status, rank bands, or the top-score envelope. Row
// overrides on the work should survive a visit, but must not masquerade
// as the colors of these marks.
export function matrixFigureOptions(presentation: MatrixPresentation, dark: boolean) {
  const { viewMode, theme } = presentation;
  const defaults = studioFigureDefaults(theme);
  if (viewMode === "weight-sensitivity") {
    return { mode: "ink", defaults: { ...defaults, accent: dark ? "#c4b5fd" : "#6d28d9" } } as const;
  }
  if (viewMode === "rank-distribution") {
    return { mode: "palette", paletteLabels: rankRoles, defaults: { ...defaults, palette: rankColors } } as const;
  }
  if (viewMode === "coverage") {
    const plot = studioFigure(presentation.figureStyle, theme);
    const tokens = figureSurface(dark, plot);
    // The old positive cell uses translucent green. A color input needs
    // the visually equivalent opaque swatch, never an rgba string.
    const surface = plot?.background ?? defaults.background;
    const measured = dark ? tint("#22c55e", surface, .16) : tint("#16a34a", surface, .12);
    const palette = [measured, tokens.subtleSurface, tokens.subtleSurface];
    return { mode: "palette", paletteLabels: coverageRoles, defaults: { ...defaults, palette } } as const;
  }
  return { mode: "matrix", defaults } as const;
}
