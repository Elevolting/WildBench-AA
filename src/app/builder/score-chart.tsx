import { modelBrand } from "./model-brand";
import { localArtworkBrand, MatrixArtworkContext } from "./matrix-artwork";
import { useContext, useId, type CSSProperties, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Customized, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from "recharts";

import { chartTheme } from "./chart-theme";
import { ChartTooltip } from "./chart-tooltip";
import { ColumnGenerationArrow, RowGenerationArrow, type GenerationEndpoints } from "./generation-arrow";
import type { WatermarkPosition } from "./leaderboard-store";
import { ModelAxisTick, modelAxisLayout, type AxisTickPosition } from "./model-axis-tick";
import { chartLabelsFor } from "./_leaderboards/ranking-chart-labels";
import { competitionRanks, providerMonogram, signedScoreAxis, type RankedModel, type SortDirection } from "./model-ranking";
import { useRankingDrag } from "./ranking-reorder";
import { visibleBasePublishers } from "./model-attribution-mark";
import { svgAttributionWidth, SvgModelAttribution } from "./svg-model-attribution";
import styles from "./builder.module.css";

interface ScoreRect {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  background?: unknown;
  payload?: ColumnModel;
}

export type ColumnModel = RankedModel & { color?: string; faded?: boolean; scoreNote?: string };
export interface ColumnAxis { maximum: number; ticks: number[] }

export function ApiPattern({ id }: { id: string }) {
  return <pattern id={id} width={12} height={12} patternUnits="userSpaceOnUse"><path d="M0 0h6v6H0zm6 6h6v6H6z" fill="#fff" opacity={0.3} /></pattern>;
}

function insideLabelColor(fill: string): string {
  const channels = [1, 3, 5].map(start => Number.parseInt(fill.slice(start, start + 2), 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.62 ? "#111214" : "#ffffff";
}

export interface ChartWatermarkOptions {
  showWatermark?: boolean;
  watermarkText?: string;
  watermarkPosition?: WatermarkPosition;
}

export function ChartSubBar({ styleOptions, legend, minWidth }: {
  styleOptions: ChartWatermarkOptions | undefined;
  legend?: ReactNode;
  minWidth?: number;
}) {
  const showWatermark = styleOptions?.showWatermark !== false &&
    (styleOptions?.showWatermark === true || styleOptions?.watermarkText !== undefined);
  if (!showWatermark && !legend) return null;

  return (
    <div className={styles.chartSubBar} style={minWidth === undefined ? undefined : { minWidth }}>
      {legend && <div className={styles.chartSubBarLegend}>{legend}</div>}
      {showWatermark && (
        <span className={styles.watermark} data-testid="studio-chart-watermark"
          data-watermark-position={styleOptions?.watermarkPosition ?? "right"}>
          <span className={styles.watermarkDot} aria-hidden="true" />
          {styleOptions?.watermarkText?.trim() || "WildBench-AA"}
        </span>
      )}
    </div>
  );
}

export interface ScoreChartStyleOptions extends ChartWatermarkOptions {
  orientation?: "vertical" | "horizontal";
  labelPosition?: "auto" | "top" | "inside";
  barRadius?: number;
  dark?: boolean;
  showGrid?: boolean;
  referenceLine?: { value: number; label: string } | null;
  highlightIds?: readonly string[];
  generationArrow?: GenerationEndpoints;
}

export function ScoreChart({
  models,
  metric,
  costLabel,
  selectedProvider,
  sortDirection,
  plotId,
  formatLabel,
  valueAxis,
  layout,
  customColors,
  styleOptions,
  legend,
  onMoveModel,
}: {
  models: ColumnModel[];
  metric: string;
  costLabel?: string;
  selectedProvider: string | null;
  sortDirection?: SortDirection;
  plotId: string;
  formatLabel: (value: number) => string;
  valueAxis?: ColumnAxis;
  layout?: "category";
  customColors?: Record<string, string>;
  styleOptions?: ScoreChartStyleOptions;
  legend?: ReactNode;
  onMoveModel?: (from: string, to: string) => void;
}) {
  const texture = useId();
  const artwork = useContext(MatrixArtworkContext);
  const drag = useRankingDrag(onMoveModel);
  const configuredArrow = styleOptions?.generationArrow;
  const arrow = configuredArrow && models.some(({ rowId }) => rowId === configuredArrow.from) &&
    models.some(({ rowId }) => rowId === configuredArrow.to) ? configuredArrow : undefined;
  const isDark = Boolean(styleOptions?.dark);
  const showGrid = styleOptions?.showGrid !== false;
  const barRadius = styleOptions?.barRadius ?? 4;
  const refLine = styleOptions?.referenceLine ?? null;
  const highlightSet = new Set(styleOptions?.highlightIds ?? []);
  const hasHighlight = highlightSet.size > 0;
  const inkColor = isDark ? "#f8fafc" : chartTheme.ink;
  const mutedColor = isDark ? "#94a3b8" : chartTheme.tick.fill;
  const gridColor = isDark ? "rgba(148, 163, 184, 0.16)" : chartTheme.grid;

  const chartLabels = chartLabelsFor(models);
  const scores = models.map((model) => model.score);
  const minVal = scores.length ? Math.min(...scores, refLine?.value ?? Infinity) : 0;
  const maxVal = scores.length ? Math.max(...scores, refLine ? refLine.value : -Infinity) : 1;
  const minimum = Math.min(0, minVal);
  const isEloRange = !valueAxis && minVal > 200 && maxVal > 0 && minVal / maxVal > 0.7;
  const spread = Math.max(10, maxVal - minVal);
  const eloLower = Math.max(0, Math.floor((minVal - spread * 0.45) / 50) * 50);
  const eloUpper = Math.ceil((maxVal + spread * 0.22) / 25) * 25;
  const longestLabel = Math.max(0, ...models.map(model => formatLabel(model.score).length + (model.scoreNote?.length ?? 0)));
  const axis = signedScoreAxis(minimum * 1.12, maxVal * 1.12, valueAxis);
  const lower = isEloRange ? eloLower : axis.minimum;
  const upper = isEloRange ? eloUpper : axis.maximum;
  const ticks = isEloRange ? undefined : axis.ticks;

  if (styleOptions?.orientation === "horizontal") {
    const ranks = competitionRanks(models, sortDirection ?? "desc");
    const rangeSpan = upper - lower;
    const refPercent = refLine ? Math.min(100, Math.max(0, ((refLine.value - lower) / rangeSpan) * 100)) : null;
    const upstreams = models.map(visibleBasePublishers);
    const markWidths = upstreams.map(items => svgAttributionWidth(items.length, 16));
    const maxMarkWidth = Math.max(0, ...markWidths);
    const listStyle = {
      ...(arrow ? { position: "relative", paddingRight: 32 } : {}),
      ...(longestLabel > 6 ? { "--hbar-value-column": `${longestLabel * 8}px` } : {}),
      ...(maxMarkWidth > 16 ? { "--hbar-logo-column": `${maxMarkWidth + 2}px` } : {}),
    } as CSSProperties;
    return <>
      <ChartSubBar styleOptions={styleOptions} legend={legend} />
      <div id={plotId} className={styles.hbarList} aria-label={`${metric} 横向条形图`} data-ranking-drag-zone={Boolean(onMoveModel) || undefined}
        data-ranking-drag-axis="y" style={listStyle}>
        {refPercent !== null && refLine && (
          <div className={styles.hbarRefBadge} style={{ color: mutedColor }}>
            参考线：{refLine.label}（{formatLabel(refLine.value)}）
          </div>
        )}
        {models.map((model, index) => {
          const brand = localArtworkBrand(artwork, model, modelBrand(model));
          const { name, effort, detail, full } = chartLabels[index];
          const baseColor = model.color ?? customColors?.[model.provider] ?? brand.color;
          const isFocused = !hasHighlight || highlightSet.has(model.rowId ?? "");
          const dimmed = Boolean(
            model.faded ||
            (selectedProvider && selectedProvider !== model.provider) ||
            !isFocused,
          );
          const zero = Math.max(0, -lower / rangeSpan * 100);
          const end = (model.score - lower) / rangeSpan * 100;
          const barFill = !isFocused ? (isDark ? "#475569" : "#cbd5e1") : baseColor;
          const rowProps = drag.rowProps(model.rowId);
          return (
            <div key={model.rowId ?? `${model.name}-${index}`} data-generation-row={model.rowId}
              {...rowProps} {...drag.handleProps(model.rowId)} className={styles.hbarRow}
              style={{ ...rowProps.style, opacity: rowProps["data-ranking-dragging"] ? undefined : dimmed ? 0.45 : 1 }}>
              <span className={styles.hbarRank} style={{ color: mutedColor }} data-testid="score-horizontal-rank" aria-label={`第 ${ranks.get(model.score)} 名`}>
                {String(ranks.get(model.score)).padStart(2, "0")}
              </span>
              <span className={styles.hbarLogo} title={brand.sourceOnly ? "Hugging Face 来源标" : undefined}>
                {upstreams[index].length > 0 ? (
                  <svg width={markWidths[index]} height={16} viewBox={`0 0 ${markWidths[index]} 16`} style={{ display: "block" }}>
                    <SvgModelAttribution model={model} upstreams={upstreams[index]} x={0} y={0} size={16} publisherColor={baseColor} />
                  </svg>
                ) : brand.logo ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={brand.logo} alt="" width={16} height={16} />
                ) : (
                  <span style={{ backgroundColor: baseColor }} className={styles.hbarMono}>
                    {providerMonogram(brand.mark)}
                  </span>
                )}
              </span>
              <span className={styles.hbarName} style={{ color: inkColor }} title={detail ? full : `${model.name} (${model.provider})`} data-model-axis-tick={model.name}>
                <span data-model-label-part="name">{isFocused && hasHighlight ? `★ ${name}` : name}</span>
                {effort && <span className={styles.hbarEffort} style={{ color: mutedColor }} data-model-label-part="effort">({effort})</span>}
                {detail && <span className={styles.hbarEffort} style={{ color: mutedColor }} data-model-label-part="detail">{detail}</span>}
              </span>
              <div className={styles.hbarTrack} style={{ backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#f0f1f3" }}>
                <span
                  className={styles.hbarFill}
                  data-texture={model.publicApi === false}
                  style={{
                    marginLeft: `${Math.min(zero, end)}%`,
                    width: `${Math.abs(end - zero)}%`,
                    backgroundColor: barFill,
                    borderRadius: barRadius,
                    boxShadow: isDark ? "inset 0 0 0 1px rgba(255,255,255,0.22)" : undefined,
                  }}
                />
                {refPercent !== null && (
                  <span
                    className={styles.hbarRefLine}
                    style={{ left: `${refPercent}%`, borderColor: isDark ? "#38bdf8" : "#741a66" }}
                  />
                )}
              </div>
              <strong className={styles.hbarValue} style={{ color: inkColor }}>
                {formatLabel(model.score)}{model.scoreNote}
              </strong>
            </div>
          );
        })}
        {arrow && <RowGenerationArrow endpoints={arrow} dark={isDark} />}
      </div>
    </>;
  }

  const baseline = Math.min(upper, Math.max(lower, 0));
  const shortestFraction = upper > lower
    ? Math.min(...scores.map((score) => Math.abs(score - baseline) / (upper - lower)))
    : 0;
  const isCategory = layout === "category";
  const labels = modelAxisLayout(models, chartLabels);
  const axisHeight = Math.max(isCategory ? 114 : 118, labels.height);
  const margin = {
    top: arrow ? 58 : 34, left: Math.max(isCategory ? 48 : 46, labels.left),
    right: Math.max(isCategory ? 26 : 24, labels.right), bottom: 0,
  };
  const minPlotWidth = Math.max(320, models.length * Math.max(isCategory ? 38 : 40, labels.pitch, longestLabel * 7 + 8) + margin.left + margin.right);
  return (
    <div className={styles.chartScroll}>
      <ChartSubBar styleOptions={styleOptions} legend={legend} minWidth={minPlotWidth} />
      <div
        id={plotId}
        data-ranking-drag-zone={Boolean(onMoveModel) || undefined}
        data-ranking-drag-axis="x"
        className={styles.scorePlot}
        style={{ minWidth: minPlotWidth, height: (isCategory ? 222 : 250) + axisHeight + (arrow ? 24 : 0) }}
        aria-label={`${metric} 模型排名柱状图`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={models}
            margin={margin}
            barCategoryGap={isCategory ? "20%" : "22%"}
          >
            <defs><ApiPattern id={texture} /></defs>
            {showGrid && <CartesianGrid vertical={false} stroke={gridColor} strokeDasharray={chartTheme.gridDash} />}
            <XAxis
              dataKey="name" interval={0} height={axisHeight} axisLine={false} tickLine={false}
              tick={(tick: AxisTickPosition) => {
                const index = tick.index ?? 0;
                const item = models[index];
                const axisTick = <ModelAxisTick {...tick} model={item} chartLabel={chartLabels[index]}
                  customColor={item.color ?? customColors?.[item.provider]} dark={isDark} />;
                return onMoveModel ? <g {...drag.rowProps(item.rowId)} {...drag.handleProps(item.rowId)}>{axisTick}</g> : axisTick;
              }}
            />
            <YAxis domain={[lower, upper]} ticks={ticks} hide allowDataOverflow />
            {lower < 0 && <ReferenceLine y={0} stroke={mutedColor} />}
            {refLine && (
              <ReferenceLine
                y={refLine.value}
                stroke={isDark ? "#38bdf8" : "#741a66"}
                strokeDasharray="4 4"
                strokeWidth={1.6}
                label={{
                  value: `${refLine.label} (${formatLabel(refLine.value)})`,
                  position: "insideTopRight",
                  fill: isDark ? "#38bdf8" : "#741a66",
                  fontSize: 11.5,
                  fontWeight: 600,
                }}
              />
            )}
            <Bar
              dataKey="score" maxBarSize={isCategory ? 26 : 36} isAnimationActive={false}
              shape={(raw: unknown) => {
                const { x, y, width, height, background, payload } = raw as ScoreRect;
                if (x === undefined || y === undefined || width === undefined || height === undefined || !payload) return <g />;
                const negative = payload.score < 0;
                const radius: [number, number, number, number] = negative ? [0, 0, barRadius, barRadius] : [barRadius, barRadius, 0, 0];
                const dims = { x, y, width, height, radius };
                const isFocused = !hasHighlight || highlightSet.has(payload.rowId ?? "");
                const rawFill = payload.color ?? customColors?.[payload.provider] ?? modelBrand(payload).color;
                const fill = !isFocused ? (isDark ? "#475569" : "#cbd5e1") : rawFill;
                const formatted = formatLabel(payload.score) + (payload.scoreNote ?? "");
                const plot = background && typeof background === "object" && "y" in background && "height" in background &&
                  typeof background.y === "number" && typeof background.height === "number"
                  ? { y: background.y, height: background.height } : null;
                const plotHeight = plot?.height ?? 0;
                const inBar = styleOptions?.labelPosition === "inside" || (
                  styleOptions?.labelPosition !== "top" && longestLabel <= 4 &&
                  shortestFraction * plotHeight >= 26 && width >= longestLabel * 6.5 + 6
                );
                const lowerEdge = Math.max(y, y + height);
                const crossesBottom = negative && plot !== null && lowerEdge + 20 > plot.y + plotHeight;
                const labelWidth = formatted.length * (width >= 30 ? 8 : 7) + 6;
                const placeInside = inBar || (crossesBottom && Math.abs(height) >= 22 && width >= labelWidth);
                const labelY = placeInside ? y + height / 2 :
                  negative && !crossesBottom ? lowerEdge + 12 : Math.min(y, y + height) - 11;
                const labelFill = placeInside && height !== 0 ? insideLabelColor(fill) : inkColor;
                const rowProps = drag.rowProps(payload.rowId);
                return (
                  <g data-model-column={payload.provider} {...rowProps} {...drag.handleProps(payload.rowId)}
                    opacity={payload.faded || (selectedProvider && selectedProvider !== payload.provider) ? 0.28 : 1}>
                    {rowProps["data-ranking-row-id"] && plot && (
                      <rect data-ranking-column-hit-area x={x} y={plot.y} width={width} height={plotHeight} fill="transparent" />
                    )}
                    {rowProps["data-ranking-drop-target"] && plot && (
                      <line className={styles.rankingColumnIndicator} x1={x - 3} y1={plot.y} x2={x - 3} y2={plot.y + plotHeight} />
                    )}
                    <Rectangle
                      {...dims}
                      fill={fill}
                      stroke={isDark ? "rgba(255,255,255,0.24)" : undefined}
                      strokeWidth={isDark ? 1 : 0}
                    />
                    {payload.publicApi === false && <Rectangle {...dims} fill={`url(#${texture})`} />}
                    <text
                      x={x + width / 2} y={labelY}
                      textAnchor="middle" dominantBaseline="central" fontSize={width >= 30 ? 13 : 12} fontWeight={500}
                      fill={labelFill} pointerEvents="none"
                    >
                      {formatted}
                    </text>
                  </g>
                );
              }}
            />
            {arrow && <Customized component={<ColumnGenerationArrow endpoints={arrow} dark={isDark} />} />}
            <Tooltip
              cursor={false} isAnimationActive={false}
              content={({ active, payload }) => {
                const model: RankedModel | undefined = payload?.[0]?.payload;
                if (!active || !model) return null;
                const label = chartLabels[models.indexOf(model)];
                return <ChartTooltip model={model} metric={metric} costLabel={costLabel} formatLabel={formatLabel}
                  displayName={label?.detail ? label.full : undefined} />;
              }}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
