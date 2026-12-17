import { modelBrand } from "../model-brand";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { paints, type FigureStyle } from "../../../shared/figure-style";
import { figureRows } from "../figure-paint";
import { markEdge, markRing, providerPalette } from "./metric-paint";
import { useLegendPosition } from "./chart-preview";
import { chartTheme } from "../chart-theme";
import { ModelAttributionMark } from "../model-attribution-mark";
import { formatValue, type MetricChartSpec, type XYChartSpec } from "./chart-spec";
import { modelSeriesStyle, statisticalColor } from "./series-identity";
import styles from "./comparison.module.css";

// Share the same intrinsic width with the live scrollport and FrameContent.
const comparisonTableWidth = 650;
const quarterPlotWidth = 600;

function extent(values: number[]): [number, number] {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const padding = (high - low) * 0.1 || Math.max(Math.abs(high) * 0.1, 1);
  return [low - padding, high + padding];
}

export function PairedView({ spec, style }: { spec: MetricChartSpec; style?: FigureStyle }) {
  const legendPosition = useLegendPosition();
  const colors = providerPalette(style, spec.rows);
  const values = spec.rows.flatMap((row) => row.values.filter((value): value is number => value !== null));
  if (!values.length) return <p className={styles.empty}>没有可显示的数值。</p>;
  const [min, max] = extent(values);
  const position = (value: number) => 100 * (spec.measures[0].reversed ? max - value : value - min) / (max - min);
  const legend = <div data-frame-role="legend" className={styles.legend}><span><i className={styles.hollowKey} />{spec.measures[0].label}</span><span><i className={styles.filledKey} />{spec.measures[1].label}</span><span>{colors ? "同一厂商使用相同色位" : "颜色表示厂商"}</span></div>;
  return <div className={styles.scroll} data-frame-plot-min-width={comparisonTableWidth} tabIndex={style ? 0 : undefined}
    role={style ? "region" : undefined} aria-label={style && "版本配对，含原值和缺测"}>
    {style && <p className={styles.scrollHint} data-export-exclude="true">左右滑动或用方向键查看全部标记和数值</p>}
    <div className={styles.table} style={{ minWidth: comparisonTableWidth }}>
      {legendPosition === "top" && legend}
      {spec.rows.map((row, index) => {
        const [first, second] = row.values;
        const color = colors?.get(row.provider) ?? modelBrand(row).color;
        const boxShadow = markRing(style, color);
        const descriptions = spec.measures.map((measure, i) => {
          const value = row.values[i];
          return `${measure.label} ${value === null ? "缺测" : formatValue(value, measure.format)}`;
        });
        const details = `${row.name}：${descriptions.join("；")}`;
        return <div className={styles.row} key={index} data-testid="paired-row">
          <strong><ModelAttributionMark model={row} size={20} />{row.name}</strong>
          <div className={styles.pairedTrack} role="img" aria-label={details}>
            {first !== null && second !== null && (
              <span className={styles.connector} style={{
                left: `${Math.min(position(first), position(second))}%`,
                width: `${Math.abs(position(first) - position(second))}%`,
              }} />
            )}
            {first !== null && <span className={styles.firstDot} style={{ left: `${position(first)}%`, borderColor: color, boxShadow }} />}
            {second !== null && <span className={styles.secondDot} style={{ left: `${position(second)}%`, background: color, boxShadow }} />}
          </div>
          <span>{descriptions.join(" / ")}</span>
        </div>;
      })}
      <div className={styles.axis}><span /> <div><span>{formatValue(spec.measures[0].reversed ? max : min, spec.measures[0].format)}</span><span>{formatValue(spec.measures[0].reversed ? min : max, spec.measures[0].format)}</span></div></div>
      {legendPosition === "bottom" && legend}
    </div>
  </div>;
}

export function BaselineView({ spec, style }: { spec: MetricChartSpec; style?: FigureStyle }) {
  const colors = providerPalette(style, spec.rows);
  if (!spec.reference) throw new Error("参考线图需要 reference。");
  const reference = spec.reference;
  const measure = spec.measures[0];
  const values = spec.rows.flatMap((row) => row.values[0] === null ? [] : [row.values[0]]);
  const [min, max] = extent([...values, reference.value, 0]);
  const position = (value: number) => 100 * (measure.reversed ? max - value : value - min) / (max - min);
  const zero = position(0);
  return <div className={styles.scroll} data-frame-plot-min-width={comparisonTableWidth} tabIndex={style ? 0 : undefined}
    role={style ? "region" : undefined} aria-label={style && "参考线对照，含原值和缺测"}>
    {style && <p className={styles.scrollHint} data-export-exclude="true">左右滑动或用方向键查看全部标记和数值</p>}
    <div className={styles.table} style={{ minWidth: comparisonTableWidth }}>
      <p className={styles.reference}>虚线：{reference.label} · {formatValue(reference.value, measure.format)}；柱从零开始</p>
      {spec.rows.map((row, index) => {
        const value = row.values[0];
        const color = colors?.get(row.provider) ?? modelBrand(row).color;
        return <div className={styles.row} key={index} data-testid="baseline-row">
          <strong><ModelAttributionMark model={row} size={20} />{row.name}</strong>
          <div className={styles.track} role="img" aria-label={`${row.name}：${value === null ? "缺测" : formatValue(value, measure.format)}；${reference.label} ${formatValue(reference.value, measure.format)}`}>
            {value !== null && <span className={styles.bar} style={{ left: `${Math.min(zero, position(value))}%`, width: `${Math.abs(position(value) - zero)}%`, background: color, boxShadow: value === 0 ? undefined : markRing(style, color) }} />}
            <span className={styles.zero} style={{ left: `${zero}%` }} /><span className={styles.referenceLine} style={{ left: `${position(reference.value)}%` }} />
          </div>
          <span>{value === null ? "缺测" : formatValue(value, measure.format)}</span>
        </div>;
      })}
      <div className={styles.axis}><span /><div><span>{formatValue(measure.reversed ? max : min, measure.format)}</span><span>{formatValue(measure.reversed ? min : max, measure.format)}</span></div></div>
    </div>
  </div>;
}

function quarterStart(timestamp: number): number {
  const date = new Date(timestamp);
  date.setUTCHours(0, 0, 0, 0);
  return date.setUTCMonth(Math.floor(date.getUTCMonth() / 3) * 3, 1);
}

function quarterLabel(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()} Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
}



export function QuarterView({ spec, style }: { spec: XYChartSpec; style?: FigureStyle }) {
  const legendPosition = useLegendPosition();
  const groups = [...new Set(spec.points.map((point) => point.series))].sort();
  const colors = style && paints(style, "palette") ? figureRows(style, groups).colors : undefined;
  const series = groups.map((name) => {
    const points = spec.points.filter((point) => point.series === name);
    const providers = [...new Set(points.map((point) => point.provider))];
    const inferredModel = providers.length === 1 && points.every((point) => point.name === name)
      && Boolean(modelBrand({ name, provider: providers[0] }).logo);
    const provider = providers.length === 1 && spec.seriesRole !== "metric" && (spec.seriesRole === "model" || inferredModel)
      ? providers[0] : undefined;
    const color = colors?.get(name) ?? (provider ? modelBrand({ name, provider }).color : statisticalColor(name));
    return { name, provider, color, edge: markEdge(style, color) };
  });
  const styledSeries = series.map((item) => {
    const siblings = series.filter((other) => item.provider && other.provider === item.provider).map((other) => other.name).sort();
    return { ...item, ...modelSeriesStyle(item.name, colors ? groups : item.provider ? siblings : [item.name]) };
  });
  const buckets = new Map<number, Map<string, number[]>>();
  for (const point of spec.points) {
    const key = quarterStart(point.x);
    const quarter = buckets.get(key) ?? new Map<string, number[]>();
    const values = quarter.get(point.series) ?? [];
    values.push(point.y);
    quarter.set(point.series, values);
    buckets.set(key, quarter);
  }
  const quarters = [...buckets.keys()].sort((a, b) => a - b);
  const data: { quarter: string; [series: string]: string | number | null }[] = [];
  for (let time = quarters[0]; time <= quarters[quarters.length - 1];) {
    const row: { quarter: string; [series: string]: string | number | null } = { quarter: quarterLabel(time) };
    for (const [groupIndex, group] of groups.entries()) {
      const key = `series${groupIndex}`;
      const values = buckets.get(time)?.get(group)?.slice().sort((a, b) => a - b);
      if (!values?.length) row[key] = null;
      else if (spec.quarterAggregation === "sum") row[key] = values.reduce((sum, value) => sum + value, 0);
      else {
        const midpoint = Math.floor(values.length / 2);
        row[key] = values.length % 2 ? values[midpoint] : (values[midpoint - 1] + values[midpoint]) / 2;
      }
    }
    data.push(row);
    const date = new Date(time);
    time = date.setUTCMonth(date.getUTCMonth() + 3, 1);
  }
  const isSum = spec.quarterAggregation === "sum";
  const legend = <div data-frame-role="legend" className={styles.legend}>{styledSeries.map((item) => <span key={item.name}>
      {item.provider && <ModelAttributionMark model={{ name: item.name, provider: item.provider }} size={18} />}
      <svg width="24" height="12" aria-hidden="true">
        {item.edge && <line x1="0" y1="6" x2="24" y2="6" stroke={item.edge} strokeWidth="5" strokeDasharray={item.dash === "solid" ? undefined : item.dash} />}
        <line x1="0" y1="6" x2="24" y2="6" stroke={item.edge ? "currentColor" : item.color} color={item.edge && item.color} strokeWidth="3" strokeDasharray={item.dash === "solid" ? undefined : item.dash} /></svg>{item.name}
    </span>)}</div>;
  return <>
    <p className={styles.reference}>按 UTC 自然季度汇总 · {spec.quarterAggregation === "sum" ? "求和" : "中位数"} · 缺失季度留空</p>
    {legendPosition === "top" && legend}
    <div className={styles.scroll} data-frame-plot-min-width={quarterPlotWidth}>
      <div className={styles.quarterPlot} style={{ minWidth: quarterPlotWidth }} data-testid="quarter-plot">
      <ResponsiveContainer width="100%" height="100%"><ComposedChart data={data} margin={{ top: 15, right: 28, bottom: 22, left: 25 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray={chartTheme.gridDash} />
        <XAxis dataKey="quarter" tick={{ ...chartTheme.tick, fill: "var(--muted)" }} tickLine={false} axisLine={false} />
        <YAxis domain={isSum ? [(dataMin: number) => Math.min(0, dataMin), (dataMax: number) => Math.max(0, dataMax)] : ["auto", "auto"]} tick={{ ...chartTheme.tick, fill: "var(--muted)" }} tickLine={false} axisLine={false} reversed={spec.y.reversed} tickFormatter={(value: number) => formatValue(value, spec.y.format)} label={{ value: spec.y.label, angle: -90, position: "insideLeft", fill: "var(--ink-secondary)", fontSize: 12 }} />
        <Tooltip cursor={false} contentStyle={{ backgroundColor: "var(--surface)", borderColor: "var(--line)", color: "var(--ink)" }} itemStyle={{ color: "var(--ink)" }} formatter={(value) => typeof value === "number" ? formatValue(value, spec.y.format) : "缺测"} />
        {isSum && <ReferenceLine y={0} stroke="var(--ink)" />}
        {!isSum && styledSeries.map((item, index) => item.edge && (
          <Line key={"outline:" + item.name} dataKey={`series${index}`} stroke={item.edge} strokeWidth={4} dot={false}
            activeDot={false} tooltipType="none" legendType="none" strokeDasharray={item.dash === "solid" ? undefined : item.dash}
            connectNulls={false} isAnimationActive={false} />
        ))}
        {styledSeries.map((item, index) => isSum ? (
          <Bar key={item.name} name={item.name} dataKey={`series${index}`} fill={item.color} fillOpacity={item.dash === "solid" ? 1 : 0.55} stroke={item.edge ?? item.color} strokeDasharray={item.dash === "solid" ? undefined : item.dash} isAnimationActive={false} />
        ) : (
          <Line key={item.name} name={item.name} dataKey={`series${index}`} stroke={item.edge ? "currentColor" : item.color} color={item.edge && item.color} strokeDasharray={item.dash === "solid" ? undefined : item.dash} strokeWidth={2} dot={item.edge ? { r: 4, stroke: item.edge, fill: item.color } : { r: 4 }} connectNulls={false} isAnimationActive={false} />
        ))}
      </ComposedChart></ResponsiveContainer>
    </div></div>
    {legendPosition === "bottom" && legend}
  </>;
}
