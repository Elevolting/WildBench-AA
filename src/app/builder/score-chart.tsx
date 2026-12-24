import { measureFigureValues } from "./figure-bounds";
import { modelBrand } from "./model-brand";
import { localArtworkBrand, MatrixArtworkContext } from "./matrix-artwork";
import { useContext, useId, type CSSProperties } from "react";
import { figureEdge, insideLabelColor, insetEdge } from "./figure-paint";
import { Bar, BarChart, CartesianGrid, Customized, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from "recharts";

import { chartTheme } from "./chart-theme";
import { ChartTooltip } from "./chart-tooltip";
import { ColumnGenerationArrow, RowGenerationArrow } from "./generation-arrow";
import { ModelAxisTick, modelAxisLayout, type AxisTickPosition } from "./model-axis-tick";
import { competitionRanks, providerMonogram } from "./model-ranking";
import { scoreChartData, type ColumnModel, type ScoreChartProps } from "./score-chart-data";
import { ChartSubBar } from "./chart-sub-bar";
import { useScoreMarks } from "./use-score-marks";
import { visibleBasePublishers } from "./model-attribution-mark";
import { svgAttributionWidth, SvgModelAttribution } from "./svg-model-attribution";
import scoreStyles from "./score-chart.module.css";

interface ScoreRect {
  index: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  background?: unknown;
  payload?: ColumnModel;
}

export function ApiPattern({ id }: { id: string }) {
  return <pattern id={id} width={12} height={12} patternUnits="userSpaceOnUse"><path d="M0 0h6v6H0zm6 6h6v6H6z" fill="#fff" opacity={0.3} /></pattern>;
}

type ScorePlot = {
  options: ScoreChartProps;
  data: ReturnType<typeof scoreChartData>;
  actions: ReturnType<typeof useScoreMarks>;
};

export function ScoreChart(options: ScoreChartProps) {
  const actions = useScoreMarks(options);
  const data = scoreChartData(options);
  const Plot = options.styleOptions?.orientation === "horizontal" ? ScoreRows : ScoreColumns;
  return <>
    <ChartSubBar styleOptions={options.styleOptions} legend={options.legend} />
    <Plot options={options} data={data} actions={actions} />
  </>;
}

function ScoreRows({ options, data, actions }: ScorePlot) {
  const { models, metric, sortDirection, customColors, formatLabel, plotId, onMoveModel } = options;
  const { arrow, paint, outlinePaint, size, weight, barWidth, spacing, grid, radius, isDark, barRadius,
    refLine, hasHighlight, inkColor, mutedColor, chartLabels, lower, upper, longestLabel, values, appearance } = data;
  const { drag, markProps } = actions;
  const artwork = useContext(MatrixArtworkContext);
  const ranks = competitionRanks(models, sortDirection ?? "desc");
  const rangeSpan = upper - lower;
  const zero = Math.max(0, -lower / rangeSpan * 100);
  const refPercent = refLine ? Math.min(100, Math.max(0, ((refLine.value - lower) / rangeSpan) * 100)) : null;
  const upstreams = models.map(visibleBasePublishers);
  const markWidths = upstreams.map(items => svgAttributionWidth(items.length, 16));
  const maxMarkWidth = Math.max(0, ...markWidths);
  // Keep an authored large number intact. Narrow plots can give it a line
  // above the common track; wrap only at a separator, never within a unit.
  const { parts: valueParts, tokenEm, columnEm } = measureFigureValues(size
    ? values : []);
  const wide = size !== undefined && size * columnEm > 112;
  const listStyle = {
    ...(wide ? {
      "--hbar-font": `${size}px`,
      "--hbar-token": tokenEm,
    } : {}),
    gap: spacing,
    ...(arrow ? { position: "relative", paddingRight: 32 } : {}),
    ...(size ? { "--hbar-value-column": `${Math.max(54, (wide ? columnEm : longestLabel * 0.82) * size)}px` } :
      longestLabel > 6 ? { "--hbar-value-column": `${longestLabel * 8}px` } : {}),
    ...(maxMarkWidth > 16 ? { "--hbar-logo-column": `${maxMarkWidth + 2}px` } : {}),
  } as CSSProperties;
  return (
    <div id={plotId} role="group" className={scoreStyles.hbarList} aria-label={`${metric} 横向条形图`} data-ranking-drag-zone={Boolean(onMoveModel) || undefined}
      data-ranking-drag-axis="y" data-wide-value={wide || undefined} style={listStyle}>
      {refPercent !== null && refLine && (
        <div className={scoreStyles.hbarRefBadge} style={{ color: mutedColor }}>
          参考线：{refLine.label}（{formatLabel(refLine.value)}）
        </div>
      )}
      {models.map((model, index) => {
        const brand = localArtworkBrand(artwork, model, modelBrand(model));
        const { name, effort, detail, full } = chartLabels[index];
        const baseColor = model.color ?? customColors?.[model.provider] ?? brand.color;
        const { focused, dimmed, fill } = appearance(model, baseColor);
        const end = (model.score - lower) / rangeSpan * 100;
        const rowProps = drag.rowProps(model.rowId);
        return (
          <div key={model.rowId ?? `${model.name}-${index}`} data-generation-row={model.rowId}
            {...rowProps} {...markProps(model, baseColor, values[index])} className={scoreStyles.hbarRow}
            style={{ ...rowProps.style, opacity: rowProps["data-ranking-dragging"] ? undefined : dimmed || !focused ? 0.45 : 1 }}>
            <span className={scoreStyles.hbarRank} style={{ color: mutedColor }} data-testid="score-horizontal-rank">
              {String(ranks.get(model.score)).padStart(2, "0")}
            </span>
            <span className={scoreStyles.hbarLogo} title={brand.sourceOnly ? "Hugging Face 来源标" : undefined}>
              {upstreams[index].length > 0 ? (
                <svg width={markWidths[index]} height={16} viewBox={`0 0 ${markWidths[index]} 16`} style={{ display: "block" }}>
                  <SvgModelAttribution model={model} upstreams={upstreams[index]} x={0} y={0} size={16} publisherColor={baseColor} />
                </svg>
              ) : brand.logo ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={brand.logo} alt="" width={16} height={16} />
              ) : (
                <span style={{ backgroundColor: baseColor }} className={scoreStyles.hbarMono}>
                  {providerMonogram(brand.mark)}
                </span>
              )}
            </span>
            <span className={scoreStyles.hbarName} style={{ color: inkColor }} title={detail ? full : `${model.name} (${model.provider})`} data-model-axis-tick={model.name}>
              <span data-model-label-part="name">{focused && hasHighlight ? `★ ${name}` : name}</span>
              {effort && <span className={scoreStyles.hbarEffort} style={{ color: mutedColor }} data-model-label-part="effort">({effort})</span>}
              {detail && <span className={scoreStyles.hbarEffort} style={{ color: mutedColor }} data-model-label-part="detail">{detail}</span>}
            </span>
            <div className={scoreStyles.hbarTrack} style={{ height: barWidth, borderRadius: radius,
              backgroundColor: grid ? grid : isDark ? "rgba(255,255,255,0.08)" : "#f0f1f3" }}>
              <span
                className={scoreStyles.hbarFill}
                data-texture={model.publicApi === false}
                style={{
                  marginLeft: `${Math.min(zero, end)}%`,
                  width: `${Math.abs(end - zero)}%`,
                  backgroundColor: fill,
                  borderRadius: barRadius,
                  boxShadow: paint && (outlinePaint || grid) ? (end !== zero ? insetEdge(figureEdge(paint, fill, paint.grid)) : undefined) :
                    isDark ? "inset 0 0 0 1px rgba(255,255,255,0.22)" : undefined,
                }}
              />
              {refPercent !== null && (
                <span
                  className={scoreStyles.hbarRefLine}
                  style={{ left: `${refPercent}%`, borderColor: isDark ? "#38bdf8" : "#741a66" }}
                />
              )}
            </div>
            <strong className={scoreStyles.hbarValue} style={{ color: inkColor, fontSize: wide ? undefined : size, fontWeight: weight }}>
              {wide ? valueParts[index].map((part, i) => i % 2 ? part : <span key={i}>{part}</span>)
                : values[index]}
            </strong>
          </div>
        );
      })}
      {arrow && <RowGenerationArrow endpoints={arrow} dark={isDark} />}
    </div>
  );
}

function ScoreColumns({ options, data, actions }: ScorePlot) {
  const { models, metric, costLabel, sample, customColors, formatLabel, plotId, layout, onMoveModel, onActivateModel, styleOptions } = options;
  const { arrow, paint, outlinePaint, size, weight, barWidth, spacing, isDark, barRadius, labelFit, labelPosition,
    refLine, showGrid, gridColor, inkColor, mutedColor, chartLabels, scores, lower, upper, ticks, longestLabel, values, appearance } = data;
  const { drag, markProps } = actions;
  const texture = useId();
  const baseline = Math.min(upper, Math.max(lower, 0));
  const shortestFraction = upper > lower
    ? Math.min(...scores.map((score) => Math.abs(score - baseline) / (upper - lower)))
    : 0;
  const isCategory = layout === "category";
  const labels = modelAxisLayout(models, chartLabels);
  const axisHeight = Math.max(isCategory ? 114 : 118, labels.height);
  const labelPitch = size ? Math.ceil(longestLabel * size * 0.84) + 10 : longestLabel * 7 + 8;
  const margin = {
    top: (arrow ? 58 : 34) + Math.max(0, (size ?? 13) - 13), left: Math.max(isCategory ? 48 : 46, labels.left),
    right: Math.max(isCategory ? 26 : 24, labels.right), bottom: 0,
  };
  const naturalPlotHeight = (isCategory ? 222 : 250) + axisHeight + (arrow ? 24 : 0);
  const minPlotWidth = Math.max(320, models.length * Math.max(isCategory ? 38 : 40, labels.pitch, labelPitch, (barWidth ?? (spacing ? (isCategory ? 26 : 36) : 0)) + (spacing ?? 0)) + margin.left + margin.right);
  return (
    <div className={scoreStyles.chartScroll} data-figure-pan={sample || undefined} data-frame-plot-min-width={minPlotWidth}>
      <div
        id={plotId}
        data-expected-columns={models.length}
        data-ranking-drag-zone={Boolean(onMoveModel) || undefined}
        data-ranking-drag-axis="x"
        role="group" className={scoreStyles.scorePlot}
        // An authored height must grow the chart, not just the surrounding paper.
        style={{ minWidth: minPlotWidth, height: `max(${naturalPlotHeight}px, var(--frame-plot-height, 0px))` }}
        aria-label={`${metric} 模型排名柱状图`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            accessibilityLayer={!sample}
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
              dataKey="score" barSize={barWidth} maxBarSize={barWidth ?? (isCategory ? 26 : 36)} isAnimationActive={false}
              shape={(raw: unknown) => {
                const { x, y, width, height, background, payload, index } = raw as ScoreRect;
                if (x === undefined || y === undefined || width === undefined || height === undefined || !payload) return <g />;
                const negative = payload.score < 0;
                const radius: [number, number, number, number] = negative ? [0, 0, barRadius, barRadius] : [barRadius, barRadius, 0, 0];
                const dims = { x, y, width, height, radius };
                const rawFill = payload.color ?? customColors?.[payload.provider] ?? modelBrand(payload).color;
                const { dimmed, fill } = appearance(payload, rawFill);
                const edge = paint && outlinePaint ? (height ? figureEdge(paint, fill) : undefined) : isDark ? "rgba(255,255,255,0.24)" : undefined;
                const formatted = values[index];
                const plot = background && typeof background === "object" && "y" in background && "height" in background &&
                  typeof background.y === "number" && typeof background.height === "number"
                  ? { y: background.y, height: background.height } : null;
                const plotHeight = plot?.height ?? 0;
                const inBar = labelPosition === "inside" || (
                  labelPosition !== "top" && longestLabel <= 4 &&
                  shortestFraction * plotHeight >= 26 && width >= longestLabel * 6.5 + 6
                );
                const lowerEdge = Math.max(y, y + height);
                const labelSize = size ?? (width >= 30 ? 13 : 12);
                const offset = labelFit ? labelSize / 2 + 5 : 11;
                const crossesBottom = negative && plot !== null && lowerEdge + (labelFit ? labelSize + 7 : 20) > plot.y + plotHeight;
                const labelWidth = formatted.length * (labelFit ? labelSize * 0.84 : width >= 30 ? 8 : 7) + 6;
                // A narrow custom bar cannot hold a complete number; put that label outside instead.
                const fits = Math.abs(height) >= labelSize + 8 && width >= labelWidth;
                // On dense observation tiles, keep labels at the plotted extremes from
                // being clipped by the SVG's data area. Do not move the bar or its scale.
                const nearTopForObservation = payload.sourceObservation !== undefined && !negative &&
                  upper > lower && (upper - payload.score) / (upper - lower) < .12;
                const placeInside = labelFit ? (inBar || crossesBottom || nearTopForObservation) && fits :
                  inBar || ((crossesBottom || nearTopForObservation) && Math.abs(height) >= 22 && width >= labelWidth);

                const labelY = placeInside ? y + height / 2 :
                  negative && !crossesBottom ? lowerEdge + (labelFit ? offset : 12) : Math.min(y, y + height) - offset;
                const inMark = placeInside && height !== 0;
                const authored = Boolean(paint || styleOptions?.localOverrides);
                const labelFill = inMark ? insideLabelColor(fill, authored) : inkColor;
                const rowProps = drag.rowProps(payload.rowId);
                return (
                  <g data-model-column={payload.provider} {...rowProps} {...markProps(payload, rawFill, formatted)}
                    opacity={dimmed ? 0.28 : 1}>
                    {(rowProps["data-ranking-row-id"] || (onActivateModel && !sample && (payload.galleryTargetKey || payload.rowId))) && plot && (
                      <rect data-ranking-column-hit-area x={x} y={plot.y} width={width} height={plotHeight} fill="transparent" />
                    )}
                    {rowProps["data-ranking-drop-target"] && plot && (
                      <line className={scoreStyles.rankingColumnIndicator} x1={x - 3} y1={plot.y} x2={x - 3} y2={plot.y + plotHeight} />
                    )}
                    <Rectangle
                      {...dims}
                      fill={fill}
                      stroke={edge}
                      strokeWidth={edge ? 1 : 0}
                    />
                    {payload.publicApi === false && <Rectangle {...dims} fill={`url(#${texture})`} />}
                    <text
                      x={x + width / 2} y={labelY}
                      textAnchor="middle" dominantBaseline="central" fontSize={labelSize} fontWeight={weight ?? 500}
                      fill={labelFill} data-source-observation={payload.sourceObservation} data-figure-in-mark={(authored && inMark) || undefined} pointerEvents="none"
                    >
                      {formatted}
                    </text>
                  </g>
                );
              }}
            />
            {arrow && <Customized component={<ColumnGenerationArrow endpoints={arrow} dark={isDark} />} />}
            {!sample && <Tooltip
              cursor={false} isAnimationActive={false}
              content={({ active, payload }) => {
                const model: ColumnModel | undefined = payload?.[0]?.payload;
                if (!active || !model) return null;
                const label = chartLabels[models.indexOf(model)];
                return <ChartTooltip model={model} metric={metric} costLabel={costLabel} formatLabel={formatLabel}
                  displayName={label?.detail || model.galleryLabel ? label?.full : undefined} />;
              }}
            />}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
