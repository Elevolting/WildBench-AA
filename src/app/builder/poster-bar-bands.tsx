import type { ReactNode } from "react";
import { chartSurfaceTokens } from "./chart-theme";
import { nativeValue, type ComparisonProps } from "./studio/_matrix/matrix-comparison";
import { toolsSuffix, type PosterBarScores } from "./studio/_matrix/matrix-poster-layout";
import type { MatrixPosterSettings } from "./matrix-store";
import { ModelAttributionMark } from "./model-attribution-mark";
import matrixStyles from "./studio/_matrix/matrix-presentation.module.css";

interface PosterBarBandsProps {
  order: readonly number[];
  capacity: number;
  baselineY: number;
  baselineColor: string;
  renderBar: (index: number) => ReactNode;
}

function PosterBarBands({ order, capacity, baselineY, baselineColor, renderBar }: PosterBarBandsProps) {
  const slots = Math.min(capacity, order.length);
  const bands = Array.from({ length: Math.ceil(order.length / capacity) }, (_, band) => {
    const start = band * capacity;
    return order.slice(start, start + capacity);
  });
  return <div style={{ display: "grid", rowGap: 14 }}>
    {bands.map((indices, band) => (
      <div key={band} data-poster-band={band} style={{ display: "grid", gridTemplateColumns: `repeat(${slots}, minmax(0, 1fr))`, columnGap: 5, position: "relative" }}>
        <span aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: baselineY, height: 1, background: baselineColor }} />
        {indices.map(renderBar)}
      </div>
    ))}
  </div>;
}

export function PosterVerticalBars({ spec, dark, rowColors, protagonistIndex, comparisonIndex, col, enhancedCol, scores, order, range, overview, capacity, numbered, posterSettings }: ComparisonProps & {
  col: number;
  enhancedCol: number | undefined;
  scores: ReadonlyMap<number, PosterBarScores>;
  order: readonly number[];
  range: { min: number; max: number };
  overview: boolean;
  capacity: number;
  numbered?: boolean;
  posterSettings: MatrixPosterSettings;
}) {
  const tokens = chartSurfaceTokens(dark);
  const measure = spec.measures[col];
  const enhancedMeasure = enhancedCol === undefined ? undefined : spec.measures[enhancedCol];
  const caption = enhancedMeasure && (toolsSuffix.test(enhancedMeasure.label) ? "w/ Tools" : "增强");
  const { min, max } = range;
  const { showTopLogos, showBottomLogos } = posterSettings;
  const plotHeight = order.length > capacity ? 120 : overview ? 212 : 150;
  const logoSize = 17;
  const step = plotHeight / (max - min || 1);
  const plotTop = enhancedMeasure ? 65 : showTopLogos ? 49 : 27;
  const baseline = -min * step;
  const toHeight = (value: number) => (value - min) * step;

  return <PosterBarBands order={order} capacity={capacity} baselineY={plotTop + plotHeight - baseline} baselineColor={tokens.baseline}
    renderBar={index => {
      const row = spec.rows[index];
      const { base, enhanced } = scores.get(index) ?? { base: null, enhanced: null };
      const value = base ?? enhanced;
      const color = rowColors[index];
      const endpoint = toHeight(value ?? 0);
      const bottom = Math.min(baseline, endpoint);
      const top = Math.max(baseline, endpoint);
      const height = top - bottom;
      const extension = base !== null && enhanced !== null && base >= 0 && enhanced > base;
      const enhancedEndpoint = enhanced === null ? endpoint : toHeight(enhanced);
      const barTop = Math.max(top, enhancedEndpoint);
      const highlighted = index === protagonistIndex || index === comparisonIndex;
      const neutral = !highlighted && (color.toLowerCase() === "#cbd5e1" || color.toLowerCase() === "#475569");
      const accent = `color-mix(in srgb, ${color} ${neutral ? 80 : 70}%, ${neutral ? "var(--ink-secondary)" : "#ffffff"})`;
      const corners = `${tokens.barRadius}px ${tokens.barRadius}px 0 0`;
      const barStyle = { left: 0, right: 0, marginInline: "auto", width: "82%", maxWidth: overview ? 60 : 36 };
      const drawLogo = showTopLogos && value !== null;
      const logoInside = height >= logoSize + 9;
      const logoBottom = logoInside ? top - logoSize - 5 : barTop + 5;
      const scoreBottom = drawLogo && !logoInside ? logoBottom + logoSize + 7 : barTop + 6;
      const label = nativeValue(base, measure);
      const enhancedLabel = enhancedMeasure && enhanced !== null ? nativeValue(enhanced, enhancedMeasure) : undefined;
      const baseLabelInside = height >= (drawLogo && logoInside ? logoSize + 26 : 19);
      return <div key={index} data-poster-model={row.name} style={{ minWidth: 0, textAlign: "center" }}>
        <div title={`${row.name} · ${measure.label} ${label}${enhancedLabel ? ` · ${enhancedMeasure?.label} ${enhancedLabel}` : ""}`}
          style={{ position: "relative", height: plotTop + plotHeight, fontSize: 11 }}>
          {height > 0 && <span aria-hidden="true" data-poster-base-bar style={{ position: "absolute", ...barStyle, bottom, height,
            background: base === null ? accent : color, borderRadius: value !== null && value < 0 ? `0 0 ${tokens.barRadius}px ${tokens.barRadius}px` : extension ? 0 : corners }} />}
          {extension && <span aria-hidden="true" data-poster-overlay-segment style={{ position: "absolute", ...barStyle,
            bottom: endpoint, height: enhancedEndpoint - endpoint, background: accent, borderRadius: corners }} />}
          {enhanced !== null && base !== null && !extension && enhanced !== base &&
            <span aria-hidden="true" style={{ position: "absolute", ...barStyle, bottom: enhancedEndpoint, height: 2, background: accent }} />}
          {value === 0 && <span aria-hidden="true" style={{ position: "absolute", bottom: baseline - 2, left: 0, right: 0, marginInline: "auto", width: 5, height: 5, borderRadius: "50%", background: color }} />}
          <div className={matrixStyles.posterBarLabel} style={{ bottom: scoreBottom, color: value === null ? "var(--muted)" : undefined }}>
            {enhancedLabel && caption && <span data-poster-overlay-caption title={enhancedMeasure?.label}>{caption}</span>}
            <strong data-poster-score>{enhancedLabel ?? label}</strong>
            {enhancedLabel && base !== null && !baseLabelInside && <small data-poster-base-score>{label} 基础</small>}
          </div>
          {enhancedLabel && base !== null && baseLabelInside && <span data-poster-base-score className={matrixStyles.posterBaseLabel}
            style={{ bottom: drawLogo ? logoBottom - 15 : top - 15 }}>{label}</span>}
          {drawLogo && <span data-poster-top-logo data-poster-logo-inside={logoInside} className={matrixStyles.posterLogo} style={{ bottom: logoBottom }}>
            <ModelAttributionMark model={row} size={logoSize} />
          </span>}
        </div>
        {(showBottomLogos || numbered || posterSettings.showModelNames) && <div style={{ paddingTop: 5, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, color: tokens.inkSecondary, overflowWrap: "anywhere", fontSize: 10, lineHeight: 1.25 }}>
          {showBottomLogos && <span data-poster-bottom-logo><ModelAttributionMark model={row} size={15} /></span>}
          {posterSettings.showModelNames && <span data-poster-model-name>{row.name}</span>}
          {numbered && <span data-poster-number title={row.name}>#{index + 1}</span>}
        </div>}
      </div>;
    }} />;
}
