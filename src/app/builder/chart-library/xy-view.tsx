import { distinctRepeatedScatterTicks, linearDisplayTicks, makeLinearAxisTickFormatter, type LinearAxisDisplay } from "../../../shared/charts/chart-axis-display";
import { createPortal } from "react-dom";
import { useContext } from "react";
import { TightPaperControls, useChartChoice, useLegendPosition, type ChartChoiceValues } from "./chart-preview";
import { CartesianGrid, Curve, type CurveProps, Customized, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";

import { paints, seriesPaint, type FigureStyle } from "../../../shared/figure-style";
import { ChartReadout } from "../chart-tooltip";
import { chartTheme } from "../chart-theme";
import { markEdge } from "./metric-paint";
import { modelBrand } from "../model-brand";
import { PointLabels, type PlotGeometry } from "../point-labels";
import { coincidentPointQualifiers } from "../point-label-coincidence";
import { ChartAnnotationOverlay } from "./chart-annotation-overlay";
import type { AuthorAnnotation } from "../../../shared/charts/author-annotations";
import { pointLabelKey, type PointLabelOffset } from "../../../shared/charts/point-label-offsets";
import { formatValue, type ChartMeasure, type PlotPoint, type XYChartSpec } from "../../../shared/charts/chart-spec";
import { SeriesLegend } from "./series-legend";
import { calibrationPlotSeries } from "./xy-calibration-series";
import { distinguishSeries, modelSeriesStyle, progressThresholdColor, statisticalColor } from "./series-identity";
import styles from "./library.module.css";

interface PointShape {
  cx?: number;
  cy?: number;
  payload?: RenderPoint;
}

interface RenderPoint extends PlotPoint {
  synthetic?: boolean;
}

function splitSegments(points: PlotPoint[]): PlotPoint[][] {
  const segments: PlotPoint[][] = [];
  for (const point of points) {
    if (!segments.length || point.breakBefore) segments.push([]);
    segments[segments.length - 1].push(point);
  }
  return segments;
}

function stepWindow(points: PlotPoint[], start: number, end: number): RenderPoint[][] {
  const segments = splitSegments(points);
  return segments.flatMap((segment, index) => {
    const first = segment[0];
    const last = segment[segment.length - 1];
    const segmentEnd = index === segments.length - 1 ? end : last.x;
    const from = Math.max(start, first.x);
    const to = Math.min(end, segmentEnd);
    if (from > to) return [];
    const prior = [...segment].reverse().find((point) => point.x <= from);
    if (!prior) return [];
    const visible: RenderPoint[] = segment.filter((point) => point.x >= from && point.x <= to);
    if (prior.x < from) visible.unshift({ ...prior, x: from, synthetic: true });
    const current = visible[visible.length - 1];
    if (current && current.x < to) visible.push({ ...current, x: to, synthetic: true });
    return [visible];
  });
}

function orderedPoints(items: PlotPoint[], kind: XYChartSpec["kind"]): PlotPoint[] {
  if (kind === "linked") {
    if (items.every((point) => point.order !== undefined)) {
      return [...items].sort((a, b) => a.order! - b.order!);
    }
    return items;
  }
  return [...items].sort((a, b) => a.x - b.x);
}

const percentageTicks = [0, 20, 40, 60, 80, 100];
const dayTicks = new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric", timeZone: "UTC" });
const monthTicks = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "short", timeZone: "UTC" });



function axisTitle(measure: ChartMeasure, showUnit: boolean): string {
  const unit = showUnit ? measure.unit?.trim() : undefined;
  const parts = measure.label.split(/[\s·（()）【】：:]+/u);
  const stated = unit && (parts.includes(unit) || measure.label.includes(`（${unit}）`) ||
    measure.label.includes(`(${unit})`) || measure.label.includes(`[${unit}]`) || measure.label.endsWith(` ${unit}`));
  const title = unit && !stated ? `${measure.label}（${unit}）` : measure.label;
  return measure.scale === "log" && !/对数|log/i.test(measure.label) ? `${title}（对数尺度）` : title;
}

function bounds(values: number[], measure: ChartMeasure): [number, number] {
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (measure.scale === "log") return [low / 1.3, high * 1.35];
  const margin = (high - low) * 0.08 || (measure.format === "date" ? 86400000 : Math.max(1, Math.abs(high) * 0.08));
  return [low - margin, high + margin];
}

function middle([low, high]: [number, number], measure: ChartMeasure): number {
  return measure.scale === "log" ? Math.sqrt(low * high) : (low + high) / 2;
}

export function nondominated(points: PlotPoint[], x: ChartMeasure, y: ChartMeasure): PlotPoint[] {
  const xOrder = x.better === "higher" ? -1 : 1;
  const yOrder = y.better === "higher" ? -1 : 1;
  const ordered = [...points].sort((a, b) => xOrder * (a.x - b.x) || yOrder * (a.y - b.y));
  const efficient: PlotPoint[] = [];
  let best = Infinity;
  for (const point of ordered) {
    if (yOrder * point.y < best) {
      efficient.push(point);
      best = yOrder * point.y;
    }
  }
  return efficient;
}

function axisTicks(domain: [number, number], measure: ChartMeasure): number[] | undefined {
  if (measure.scale === "linear") return undefined;
  const [low, high] = domain;
  const start = Math.floor(Math.log10(low));
  const count = Math.ceil(Math.log10(high)) - start + 1;
  const factors = count <= 5 ? [1, 2, 5] : [1];
  const stride = Math.max(1, Math.ceil(count / 10));
  const ticks = Array.from({ length: count }, (_, i) => i).filter((i) => i % stride === 0)
    .flatMap((i) => factors.map((factor) => factor * 10 ** (start + i)))
    .filter((tick) => tick >= low && tick <= high);
  return ticks.length >= 2 ? ticks : [low, middle(domain, measure), high];
}

function pointLabel(point: PlotPoint, spec: XYChartSpec) {
  return [point.name, point.provider, point.series !== point.name && point.series,
    spec.x.label + " " + formatValue(point.x, spec.x.format), spec.y.label + " " + formatValue(point.y, spec.y.format),
    point.samples !== undefined && "样本量 " + point.samples].filter(Boolean).join(" · ");
}

function PlotTooltip({ point, spec }: { point: PlotPoint; spec: XYChartSpec }) {
  const values = [
    { label: spec.x.label, value: formatValue(point.x, spec.x.format) },
    { label: spec.y.label, value: formatValue(point.y, spec.y.format) },
  ];
  if (point.samples !== undefined) values.push({ label: "样本量", value: formatValue(point.samples, "number") });
  return <ChartReadout name={point.name} provider={point.provider} values={values} note={point.series !== point.name && spec.kind === "linked" ? point.series : null} />;
}

function TimeRange({ dates, start, end, setStart, setEnd, proof = false }: {
  proof?: boolean; dates: number[]; start: number; end: number; setStart: (v: number) => void; setEnd: (v: number) => void;
}) {
  const minimum = dates[0];
  const maximum = dates[dates.length - 1];
  const from = (start - minimum) / (maximum - minimum) * 100;
  const to = (end - minimum) / (maximum - minimum) * 100;
  return (
    <div className={styles.timeRange} data-export-exclude="true">
      <output htmlFor={proof ? undefined : "chart-range-start"}>{formatValue(start, "date")}</output>
      <div data-frame-control="true" className={styles.timeTrack}>
        <span style={{ left: `${from}%`, right: `${100 - to}%` }} />
        <input id={proof ? undefined : "chart-range-start"} data-testid={proof ? undefined : "chart-range-start"} type="range" min={minimum} max={maximum} step="any" value={start} aria-label="开始日期"
          aria-valuetext={formatValue(start, "date")} onChange={(event) => setStart(Math.min(end, Number(event.target.value)))} />
        <input id={proof ? undefined : "chart-range-end"} data-testid={proof ? undefined : "chart-range-end"} type="range" min={minimum} max={maximum} step="any" value={end} aria-label="结束日期"
          aria-valuetext={formatValue(end, "date")} onChange={(event) => setEnd(Math.max(start, Number(event.target.value)))} />
      </div>
      <output htmlFor={proof ? undefined : "chart-range-end"}>{formatValue(end, "date")}</output>
    </div>
  );
}

/** The unstyled swatch, legend and plot use the same identity and the
 * same provider/threshold resolution before any range filtering. */
export function xyGroups(spec: XYChartSpec, derivedCalibrationBins = false, renderNativeRaw = false) {
  const linked = ["linked", "line", "step", "calibration"].includes(spec.kind);
  const nativeRaw = renderNativeRaw && spec.kind === "calibration" && !!spec.calibrationObservations?.length;
  const partition = (derivedCalibrationBins || nativeRaw) && spec.kind === "calibration"
    ? calibrationPlotSeries(spec.points) : undefined;
  // Old styling tools still address the author-supplied series label. For an
  // ordinary raw chart split only a demonstrated collision, without migrating
  // the author’s color, dash, point shape or stored work.
  const isolated = derivedCalibrationBins || partition?.collides ? partition : undefined;
  const groupKey = isolated?.key ?? ((point: PlotPoint) => linked ? point.series : point.provider);
  const viewLabel = (id: string) => isolated?.labels.get(id) ?? id;
  const groups = new Map<string, PlotPoint[]>();
  for (const point of spec.points) {
    const key = groupKey(point);
    const items = groups.get(key);
    if (items) items.push(point);
    else groups.set(key, [point]);
  }
  const byProvider = new Map<string, string[]>();
  for (const [id, items] of groups) {
    const provider = items[0].provider;
    if (items.every(point => point.provider === provider)) {
      const names = byProvider.get(provider) ?? [];
      names.push(viewLabel(id));
      byProvider.set(provider, names);
    }
  }
  const modelSeries = spec.kind !== "step" && spec.seriesRole !== "metric";
  const sortedLabels = [...groups.keys()].map(viewLabel).sort();
  const entries = [...groups].map(([id, items]) => {
    const label = viewLabel(id);
    const modelName = isolated && label !== items[0].series ? items[0].name : undefined;
    const providers = [...new Set(items.map((point) => point.provider))];
    const inferredModel = spec.kind !== "line" || items.every((point) => point.name === label) && providers.length === 1 && Boolean(modelBrand({ name: label, provider: providers[0] }).logo);
    const provider = modelSeries && providers.length === 1 && (spec.seriesRole === "model" || inferredModel) ? providers[0] : undefined;
    const siblings = provider ? byProvider.get(provider) ?? [] : [];
    const thresholdColor = spec.kind === "step" ? progressThresholdColor(label) : undefined;
    const style = thresholdColor ? { dash: "solid", symbol: "square" as const } : modelSeriesStyle(label, provider ? siblings : sortedLabels);
    const originalColor = provider ? modelBrand({ name: modelName ?? label, provider }).color : thresholdColor ?? statisticalColor(label);
    return { label, items, provider, style, thresholdColor, originalColor,
      choiceKey: isolated ? id : undefined, modelName, paintKey: nativeRaw && isolated ? items[0].series : undefined };
  });
  return { entries, sortedLabels, groupKey, linked };
}

export function xyWindow(spec: XYChartSpec, range: ChartChoiceValues["range"]) {
  const dates = [...new Set(spec.points.map(point => point.x))].sort((a, b) => a - b);
  const dateKey = dates.join(",");
  const start = range?.dates === dateKey ? range.start : dates[0];
  const end = range?.dates === dateKey ? range.end : dates[dates.length - 1];
  const timeline = (spec.kind === "line" || spec.kind === "step") && spec.x.format === "date";
  function segments(items: PlotPoint[]): RenderPoint[][] {
    const ordered = orderedPoints(items, spec.kind);
    if (!timeline) return [ordered];
    if (spec.kind === "step") return stepWindow(ordered, start, end);
    return splitSegments(ordered).map(segment => segment.filter(point => point.x >= start && point.x <= end));
  }
  return { dates, dateKey, start, end, timeline, segments };
}

export function XYView({ spec, figureStyle, xDisplay, xTickDecimals, yDisplay, yTickDecimals, pointLabelOffsets, annotations, sample = false, authorProof = false, authoredPlotGeometry = false, registeredUnits = false, derivedCalibrationBins = false }: { spec: XYChartSpec; figureStyle?: FigureStyle; xDisplay?: LinearAxisDisplay; xTickDecimals?: number; yDisplay?: LinearAxisDisplay; yTickDecimals?: number; pointLabelOffsets?: readonly PointLabelOffset[]; annotations?: readonly AuthorAnnotation[]; sample?: boolean; authorProof?: boolean; authoredPlotGeometry?: boolean; registeredUnits?: boolean; derivedCalibrationBins?: boolean }) {
  const [highlight, setSelected] = useChartChoice("highlight", null);
  const { entries, sortedLabels, groupKey, linked } = xyGroups(spec, derivedCalibrationBins, true);
  const legend = useLegendPosition(figureStyle?.legend);
  const [range, setRange] = useChartChoice("range", null);
  const tightControls = useContext(TightPaperControls);
  if (!spec.points.length) return <p className={styles.empty}>没有可显示的数据点。</p>;
  const { dates, dateKey, start, end, timeline, segments: visibleSegments } = xyWindow(spec, range);
  const setStart = (value: number) => setRange({ dates: dateKey, start: value, end });
  const setEnd = (value: number) => setRange({ dates: dateKey, start, end: value });
  const exactCalibration = spec.kind === "calibration" && (derivedCalibrationBins || !!spec.calibrationObservations?.length);
  const selected = legend === "hidden" || (exactCalibration && !entries.some(entry => (entry.choiceKey ?? entry.label) === highlight))
    ? null : highlight;
  const labelled = ["scatter", "frontier", "linked"].includes(spec.kind);
  const calibration = spec.kind === "calibration";
  const tradeoff = spec.kind === "frontier" || spec.kind === "linked";
  const points = timeline ? spec.points.filter((point) => point.x >= start && point.x <= end) : spec.points;
  const paintLabels = entries.some(entry => entry.paintKey !== undefined)
    ? [...new Set(entries.map(entry => entry.paintKey ?? entry.label))].sort() : sortedLabels;
  const slots = figureStyle && new Map(paintLabels.map((label, index) => [label, index]));
  const series = distinguishSeries(entries.map(({ label, items, provider, style, thresholdColor, originalColor, choiceKey, modelName, paintKey }) => {
    const segments = visibleSegments(items);
    const paintId = paintKey ?? label;
    const customized = figureStyle && (paints(figureStyle, "palette") || paints(figureStyle, "lineStyle") ||
      paints(figureStyle, "pointShape") || figureStyle.series?.some(item => item.id === paintId));
    const paint = customized ? seriesPaint(figureStyle, paintId, paintLabels, { ...style, color: originalColor }, slots) : undefined;
    const color = paint?.color ?? originalColor;
    const authored = paints(figureStyle, "palette") || figureStyle?.series?.some(item => item.id === paintId && item.color);
    const edge = authored || paints(figureStyle, "background") ? markEdge(figureStyle, color) : undefined;
    return {
      label,
      provider,
      choiceKey,
      paintKey,
      modelName,
      edge,
      thresholdColor,
      dash: linked ? paint?.dash ?? (thresholdColor ? undefined : style.dash) : undefined,
      markerOnly: !linked && !!(paint || edge),
      symbol: paint?.symbol ?? style.symbol,
      points: segments.flat(),
      segments,
      color,
    };
  }), figureStyle, linked);
  function dateFormatterForX(value: number) {
    return (end - start < 110 * 86400000 ? dayTicks : monthTicks).format(value);
  }
  const visiblePoints: RenderPoint[] = timeline ? series.flatMap((item) => item.points) : points;
  const domainPoints = visiblePoints.length ? visiblePoints : spec.points;
  const xDomain: [number, number] = calibration ? [0, 100]
    : xDisplay ? [xDisplay.min, xDisplay.max]
    : timeline ? bounds([start, end], spec.x) : bounds(points.map((point) => point.x), spec.x);
  const yDomain: [number, number] = calibration ? [0, 100] : yDisplay ? [yDisplay.min,yDisplay.max] : bounds(domainPoints.map((point) => point.y), spec.y);
  const repeatedScatterXTicks = spec.kind === "scatter" && spec.x.scale === "linear" && spec.x.format !== "date"
    ? distinctRepeatedScatterTicks(visiblePoints.map(point => point.x), xDomain) : undefined;
  const xTicks = calibration ? percentageTicks : (xDisplay ? linearDisplayTicks(xDisplay) : axisTicks(xDomain, spec.x)) ?? repeatedScatterXTicks;
  const yTicks = calibration ? percentageTicks : yDisplay ? linearDisplayTicks(yDisplay) : axisTicks(yDomain, spec.y);
  const formatYTick = yTickDecimals === undefined || spec.y.format === "date"
    ? (value: number) => formatValue(value, spec.y.format)
    : makeLinearAxisTickFormatter(yTickDecimals, spec.y.format, yTicks ?? []);
  const formatXTick = spec.x.format === "date" ? dateFormatterForX : xTickDecimals === undefined
    ? (value: number) => formatValue(value, spec.x.format) : makeLinearAxisTickFormatter(xTickDecimals, spec.x.format, xTicks ?? []);
  const customScatterAxes = spec.kind === "scatter" && Boolean(xDisplay || yDisplay || xTickDecimals !== undefined || yTickDecimals !== undefined);
  const xMid = middle(xDomain, spec.x);
  const yMid = middle(yDomain, spec.y);
  const attractiveX: [number, number] = spec.x.better === "lower" ? [xDomain[0], xMid] : [xMid, xDomain[1]];
  const attractiveY: [number, number] = spec.y.better === "lower" ? [yDomain[0], yMid] : [yMid, yDomain[1]];
  const opposedX = spec.x.better === "lower" ? [xMid, xDomain[1]] : [xDomain[0], xMid];
  const opposedY = spec.y.better === "lower" ? [yMid, yDomain[1]] : [yDomain[0], yMid];
  const frontier = tradeoff ? nondominated(points, spec.x, spec.y) : [];
  const endLabels = spec.kind === "step" ? series.flatMap((item) => item.points.slice(-1).map((point) => ({
    ...point, name: `${item.label} · ${formatValue(point.y, spec.y.format)}`,
  }))) : [];
  const outsideY = ({ y }: PlotPoint) => Boolean(yDisplay && (y < yDisplay.min || y > yDisplay.max));
  const outsideX = ({ x }: PlotPoint) => Boolean(xDisplay && (x < xDisplay.min || x > xDisplay.max));
  const displayPoints = (labelled ? points : endLabels).filter(point => !outsideX(point) && !outsideY(point));
  const coincident = labelled ? coincidentPointQualifiers(displayPoints) : undefined;
  // Date-step continuity adds synthetic clip-window endpoints for drawing,
  // never count those endpoints as observed points in the exported disclosure.
  const clippedX = xDisplay ? points.filter(outsideX).length : 0;
  const clippedY = yDisplay ? points.filter(outsideY).length : 0;
  const clippedCarry = yDisplay && spec.kind === "step" && visiblePoints.some(point => point.synthetic && outsideY(point));
  const plotMinWidth = sample && !authorProof && !authoredPlotGeometry ? 380 : 600;

  return (
    <>
      {annotations?.length ? <section aria-label="图中标注" className={styles.plotKey} data-author-annotation-notes="" style={{display:"block",lineHeight:1.45}}>
        <strong>图中标注</strong>
        <ol style={{ listStyle:"none", marginBlock: "0.25rem 0.6rem", paddingInlineStart: 0 }}>{annotations.map(({id, kind, text},index) => <li key={id}>
          <span aria-hidden="true">{index + 1}. </span>
          {kind === "rule" ? "参考线" : kind === "note" ? "文字注释" : kind === "arrow" ? "箭头" : "重点区域"}
          {text ? `：${text}` : ""}
        </li>)}</ol>
      </section> : null}
      {legend === "top" && <SeriesLegend sample={sample} authorProof={authorProof} items={series} selected={selected} onSelect={setSelected} />}
      {tradeoff && <p className={styles.plotKey}><span className={styles.areaKey} /> 优势区域（轴范围中点划分） <span className={styles.lineKey} /> 当前全部数据的帕累托前沿{legend !== "hidden" && "；图例仅高亮"}</p>}
      {clippedX > 0 && <p className={styles.plotKey} data-axis-x-range-note>横轴范围外：{clippedX} 个观测点未在图内显示；原始数据保留。</p>}
      {clippedY > 0 && <p className={styles.plotKey} data-axis-range-note>纵轴范围外：{clippedY} 个观测点未在图内显示；原始数据保留。</p>}
      {clippedCarry && <p className={styles.plotKey}>部分阶梯延续线超出纵轴范围。</p>}
      {!!coincident?.size && <p className={styles.plotKey} data-coincident-point-note="">同名同坐标记录以厂商或系列区分。引线指向原测点，文字为避开重叠可错开显示，不改原值或已存偏移。</p>}
      {calibration && <p className={styles.plotKey}><span className={styles.lineKey} /> 理想校准（y = x） · {spec.calibrationObservations ? "置信度每 0.1 分箱，排除拒答，每箱至少 20 个回答，各基准等权" : derivedCalibrationBins ? "本快照原始观测重算的派生分箱" : "输入数据为已汇总的置信度分箱"}</p>}
      <div className={styles.scrollChart} role="group" aria-label={`横向滚动图表 · ${spec.title}`} tabIndex={sample ? undefined : 0} data-frame-plot-min-width={plotMinWidth}>
        <div className={styles.plot} data-frame-aspect-plot="" style={{ minWidth: plotMinWidth, minHeight: "var(--frame-plot-height, 0px)" }}>
          <ResponsiveContainer width="100%" height="100%">
            {/* A zero-width date domain uses different ticks. Reset its Recharts
                state at the boundary rather than leaving stale duplicate dates
                in the restored full-range paper and PNG. */}
            <ScatterChart key={timeline ? (start === end ? "single-date" : "date-span") : undefined}
              margin={{ top: 16, bottom: 35, right: 28, left: 36 }}>
              <CartesianGrid vertical={calibration} stroke="var(--line)" strokeDasharray={chartTheme.gridDash} />
              {tradeoff && <ReferenceArea x1={attractiveX[0]} x2={attractiveX[1]} y1={attractiveY[0]} y2={attractiveY[1]} fill={chartTheme.focusArea} fillOpacity={1} ifOverflow="hidden" stroke="none" />}
              {tradeoff && <ReferenceArea x1={opposedX[0]} x2={opposedX[1]} y1={opposedY[0]} y2={opposedY[1]} fill="var(--control)" ifOverflow="hidden" stroke="none" />}
              {calibration && (
                <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 100, y: 100 }]} stroke="var(--ink-secondary)" strokeDasharray="4 5" />
              )}
              <XAxis
                type="number" dataKey="x" scale={spec.x.scale} domain={xDomain} reversed={spec.x.reversed}
                ticks={xTicks} allowDataOverflow tick={{ ...chartTheme.tick, fill: "var(--muted)" }} minTickGap={17}
                tickLine={false} axisLine={false}
                tickFormatter={formatXTick}
                label={{ value: axisTitle(spec.x, customScatterAxes || registeredUnits), position: "bottom", offset: 13, fill: "var(--ink-secondary)", fontSize: 12 }}
              />
              <YAxis
                type="number" dataKey="y" scale={spec.y.scale} domain={yDomain} reversed={spec.y.reversed}
                ticks={yTicks} allowDataOverflow tick={{ ...chartTheme.tick, fill: "var(--muted)" }} width={63}
                tickLine={false} axisLine={false}
                tickFormatter={formatYTick}
                label={{ value: axisTitle(spec.y, customScatterAxes || registeredUnits), angle: -90, position: "left", fill: "var(--ink-secondary)", fontSize: 12 }}
              />
              {frontier.length > 0 && (
                <Scatter data={frontier} line={{ stroke: "var(--ink-secondary)", strokeDasharray: "0.1 6", strokeLinecap: "round", strokeWidth: 2.5 }} shape={({ payload }: PointShape) => <title>{payload && "前沿 · " + pointLabel(payload, spec)}</title>} isAnimationActive={false} />
              )}
              {series.flatMap((item) => {
                const identity = item.choiceKey ?? item.label;
                const opacity = selected && selected !== identity ? 0.19 : 1;
                const squareRadius = item.thresholdColor ? 4 : 4.8;
                const width = item.thresholdColor ? 1 : 2;
                const dash = item.dash === "solid" ? undefined : item.dash;
                const type = spec.kind === "step" ? "stepAfter" : "linear";
                // Retain the actual swatch inside the contrasting outline.
                // Legacy dark CSS otherwise replaces certain dark strokes.
                const line = item.edge ? ({ points }: CurveProps) => (
                  <g opacity={opacity} fill="none" strokeDasharray={dash}>
                    <Curve type={type} points={points} stroke="currentColor" color={item.edge} strokeWidth={width + 1.6} />
                    <Curve type={type} points={points} stroke="currentColor" color={item.color} strokeWidth={width} />
                  </g>
                ) : { stroke: item.color, strokeOpacity: opacity, strokeWidth: width, strokeDasharray: dash };
                return item.segments.map((segment, index) => (
                  <Scatter
                    key={`${identity}-${index}`} name={item.label} data={segment}
                    line={linked ? line : undefined}
                    lineJointType={type}
                    isAnimationActive={false}
                    shape={({ cx, cy, payload }: PointShape) => payload?.synthetic ? <title>{"阶梯延伸 · " + pointLabel(payload, spec)}</title> : <>
                      <title>{payload && pointLabel(payload, spec)}</title>
                      <g transform={`translate(${cx ?? 0}, ${cy ?? 0})`} fill={item.color} fillOpacity={opacity} stroke={item.edge ?? (item.thresholdColor ? "none" : "white")} strokeWidth={1.2} data-point-name={payload?.name} data-series-id={identity}>
                        {item.symbol === "square" ? <rect x={-squareRadius} y={-squareRadius} width={2 * squareRadius} height={2 * squareRadius} />
                          : item.symbol === "diamond" ? <path d="M0 -6 L6 0 L0 6 L-6 0 Z" />
                          : <circle r={linked ? 4.8 : 6.2} />}
                      </g>
                    </>}
                  />
                ));
              })}
              {displayPoints.length > 0 && (
                <Customized component={(geometry: PlotGeometry) => (
                  <PointLabels models={displayPoints.map((point) => {
                    const labelKey = labelled ? pointLabelKey(point) : undefined;
                    return { ...point, provider: groupKey(point), labelKey,
                      coincidentQualifier: labelKey ? coincident?.get(labelKey) : undefined };
                  })} selectedProvider={selected} geometry={geometry} manual={labelled ? pointLabelOffsets : undefined} />
                )} />
              )}
              {annotations?.length ? <Customized component={(geometry: PlotGeometry) =>
                <ChartAnnotationOverlay geometry={geometry} annotations={annotations} avoid={points} />} /> : null}
              {!sample && <Tooltip cursor={false} isAnimationActive={false} content={({ active, payload }) => {
                const point: PlotPoint | undefined = payload?.[0]?.payload;
                return active && point ? <PlotTooltip point={point} spec={spec} /> : null;
              }} />}
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </div>
      {legend === "bottom" && <SeriesLegend sample={sample} authorProof={authorProof} items={series} selected={selected} onSelect={setSelected} />}
      {timeline && dates.length > 1 && <>
        <p className={styles.tightPaperDateRange} data-frame-role="date-range">
          日期范围：{formatValue(start, "date")} 至 {formatValue(end, "date")}
        </p>
        {authorProof && tightControls === undefined &&
          <TimeRange proof dates={dates} start={start} end={end} setStart={setStart} setEnd={setEnd} />}
        {!sample && (tightControls === undefined ?
          <TimeRange dates={dates} start={start} end={end} setStart={setStart} setEnd={setEnd} /> :
          tightControls && createPortal(<TimeRange dates={dates} start={start} end={end} setStart={setStart} setEnd={setEnd} />, tightControls))}
      </>}
    </>
  );
}
