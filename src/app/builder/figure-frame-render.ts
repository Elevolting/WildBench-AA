import { createElement, type CSSProperties } from "react";
import { figureDecimalParts, type FigureFrame, type FigureRankColumn, type FigureRowEmphasis, type FigureTableDecoration, type FigureTypeRole, type FigureTypeScale } from "../../shared/figure-frame";
import { figurePresets, readFigureStyle, type FigureStyle } from "../../shared/figure-style";

/** A rendering-only paper override. Never persist it or recolor the data. */
export function framePaint(style: FigureStyle | undefined, frame: FigureFrame | undefined): FigureStyle | undefined {
  if (!frame || frame.background === "auto") return style;
  const source = style ?? figurePresets[0].style;
  const channels = style && !style.applied && !style.localOnly ? undefined : [...new Set([...(style?.applied ?? []), "background" as const])];
  return readFigureStyle({ ...source, localOnly: undefined, applied: channels, background: frame.background });
}

export function framePaperStyle(frame: FigureFrame, fitRatio: string | undefined = frame.ratio): CSSProperties {
  return {
    "--frame-pad": `${Math.max(frame.padding, Math.ceil(Math.max(0, frame.radius - frame.borderWidth) * (1 - Math.SQRT1_2)))}px`,
    "--frame-gap": `${frame.gap}px`,
    "--frame-border": `${frame.borderWidth}px`,
    "--frame-border-color": frame.borderColor,
    "--frame-radius": `${frame.radius}px`,
    "--frame-plot-height": frame.plotHeight ? `${frame.plotHeight}px` : undefined,
    "--frame-aspect-plot-height": frame.aspectPlotHeight === undefined ? undefined : `${frame.aspectPlotHeight}px`,
    "--frame-ratio": fitRatio && fitRatio !== "auto" ? fitRatio.replace(":", " / ") : undefined,
  } as CSSProperties;
}

export function frameData(frame: FigureFrame | undefined) {
  if (!frame) return {};
  return {
    "data-figure-frame": frame.layout,
    "data-frame-ratio": frame.ratio,
    "data-frame-aspect-width": frame.aspectInkWidth,
    "data-frame-tight-paper": frame.trimExtraPaper,
    "data-frame-title": frame.title,
    "data-frame-subtitle": frame.subtitle,
    "data-frame-legend": frame.legend,
    "data-frame-watermark": frame.watermark,
    "data-frame-source": frame.source,
    "data-frame-border-width": frame.borderWidth,
    "data-frame-border-color": frame.borderColor,
    "data-frame-radius": frame.radius,
  };
}


/** Keep the decimal glyph at a common position without padding the value
 * with artificial zeros. Printing/export use the same pairs as preview. */
export function figureNumberAlign(align?: FigureRankColumn["align"]) {
  return align === "decimal" ? "end" : align;
}
export function figureDecimalLabel(label: string, width?: number) {
  const parts = width ? figureDecimalParts(label) : undefined;
  if (!parts) return label;
  return createElement("span", {
    "data-figure-decimal-value": true, "aria-label": label,
    style: { display: "inline-grid", gridTemplateColumns: `max-content ${width}ch`, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" },
  }, createElement("span", { style: { textAlign: "end" } }, parts[0]),
  createElement("span", { "data-figure-decimal-tail": true, style: { textAlign: "start" } }, parts[1]));
}


export function figureTypeStyle(roles: FigureTypeScale | undefined, role: FigureTypeRole): CSSProperties | undefined {
  const choice = roles?.[role];
  if (!choice) return;
  return { fontSize: choice.size === undefined ? undefined : choice.size + "px", fontWeight: choice.weight,
    ...(choice.size !== undefined ? { lineHeight: "1.3" } : {}) };
}


/** CSS checks the actual table, not a potentially stale local mode after
 * switching works. It also works in the Work Center's unframed card. */
export function figureTableTitleProps(roles: FigureTypeScale | undefined) {
  const title = roles?.title;
  if (!title) return {};
  return {
    "data-figure-type": "title",
    "data-typed-title-size": (title.size !== undefined) || undefined,
    "data-typed-title-weight": (title.weight !== undefined) || undefined,
    style: {
      "--typed-table-title-size": title.size === undefined ? undefined : title.size + "px",
      "--typed-table-title-weight": title.weight,
    } as CSSProperties,
  };
}


export function figureNumericMinWidth(labels: readonly string[], fontSize: number, padding: number, tailWidth = 0) {
  const widest = labels.reduce((max, label) => {
    const glyphs = Array.from(label).reduce((sum, char) => sum + (/[\p{Script=Han}]/u.test(char) ? 1.04 : .70), 0);
    const parts = tailWidth ? figureDecimalParts(label) : null;
    const extra = parts ? Math.max(0, tailWidth - parts[1].length) * .70 : 0;
    return Math.max(max, (glyphs + extra) * fontSize);
  }, 0);
  return Math.ceil(widest + 2 * padding + 3);
}

export function figureTableDecorationStyle(value: FigureTableDecoration | undefined): CSSProperties {
  if (!value) return {};
  return {
    ...(value.rules && value.rules !== "none" ? { "--table-rule-width": (value.weight ?? 1) + "px", "--table-rule-dash": value.dash ?? "solid" } : {}),
    ...(value.radius === undefined ? {} : { "--table-cell-radius": value.radius + "px" }),
    ...(value.groupFill ? { "--table-group-fill": value.groupFill } : {}),
  } as CSSProperties;
}

export function figureTableDecorationData(value: FigureTableDecoration | undefined) {
  return {
    "data-figure-table-rules": value?.rules,
    "data-figure-table-radius": value?.radius === undefined ? undefined : true,
    "data-figure-table-striped": value?.striped,
    "data-figure-table-group": value?.groupFill ? true : undefined,
  };
}

export function figureRowEmphasisData(mark: FigureRowEmphasis | undefined) {
  return {
    "data-figure-row-bold": mark?.bold,
    "data-figure-row-outline": mark?.outline,
    "data-figure-row-highlight": mark?.highlight,
  };
}
