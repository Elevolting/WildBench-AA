import { figurePresets, type FigureChannel, type FigureStyle } from "../../shared/figure-style";

export type FigureMode = "gap" | "distribution" | "horizontal" | "bars" | "matrix" | "series" | "scatter" | "palette" | "heatmap" | "correlation" | "ink" | "plain";

/** Single scope contract for controls, preset notices and rendering. */
export function takesChannel(mode: FigureMode, key: FigureChannel): boolean {
  switch (key) {
    case "background": case "text": case "accent": case "font": case "fontSize": case "fontWeight": return true;
    case "grid": return mode !== "plain";
    case "distribution": return mode === "distribution";
    case "positive": case "negative": return mode === "gap" || mode === "heatmap" || mode === "correlation";
    case "neutral": return mode === "gap" || mode === "heatmap";
    case "palette": return ["series", "scatter", "bars", "horizontal", "matrix", "palette"].includes(mode);
    case "lineStyle": return mode === "series";
    case "pointShape": case "legend": return mode === "series" || mode === "scatter";
    case "barWidth": case "radius": case "spacing": return ["gap", "distribution", "bars", "horizontal"].includes(mode);
    case "labelPosition": return mode === "bars";
  }
}

/** Project only sparse edits. Never persist this rendering copy or replace
 * the work's original style: a different view may need the other fields. */
export function scopedFigure(mode: FigureMode, style?: FigureStyle, allowRows: boolean | ReadonlySet<string> = true): FigureStyle | undefined {
  if (!style || !(style.localOnly || style.applied)) return style;
  const applied = style.applied?.filter(key => takesChannel(mode, key));
  // A retained override can become visible again after undo. It must not
  // opt unrelated rows in to text/mark adjustments while its owner is absent.
  const rowScope = allowRows && ["gap", "horizontal", "bars", "matrix", "palette"].includes(mode);
  const rows = !rowScope ? undefined : typeof allowRows === "boolean" ? style.rowColors :
    style.rowColors?.filter(item => allowRows.has(item.id));
  const series = mode === "series" ? style.series : mode === "scatter"
    ? style.series?.filter(item => item.color || item.pointShape) : undefined;
  if (!applied?.length && !rows?.length && !series?.length) return;
  if (applied?.length === style.applied?.length && rows === style.rowColors && series === style.series) return style;
  const result: FigureStyle = { ...figurePresets[0].style };
  if (rows?.length) result.rowColors = rows;
  if (series?.length) result.series = series;
  if (applied?.length) {
    result.applied = applied;
    for (const key of applied) Object.assign(result, { [key]: style[key] });
  } else result.localOnly = true;
  return result;
}
