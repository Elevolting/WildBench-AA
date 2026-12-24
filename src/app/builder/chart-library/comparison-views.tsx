import { modelBrand } from "../model-brand";
import { useMemo } from "react";
import { shortQuarterAxes,quarterMargins,quarterYAxisWidth,quarterXAxisHeight } from "../../../shared/charts/quarter-metric-axes";
import { QuarterAxisProbe,useQuarterAxes } from "./quarter-axis-proof";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { figureHeaderUnit } from "../../../shared/figure-frame";
import { aggregateNativeQuarterSeries } from "../../../shared/charts/quarter-aggregation";
import { pairedAxisCompatibility, type PairedAxisCompatibility } from "../../../shared/charts/paired-axis-compatibility";
import { paints, type FigureStyle } from "../../../shared/figure-style";
import { figureRows } from "../figure-paint";
import { markEdge, markRing, providerPalette } from "./metric-paint";
import { useLegendPosition } from "./chart-preview";
import { chartTheme } from "../chart-theme";
import { ModelAttributionMark } from "../model-attribution-mark";
import { formatValue, type MetricChartSpec, type XYChartSpec } from "../../../shared/charts/chart-spec";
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

const pairedIndependentNotes: Record<Exclude<PairedAxisCompatibility, "shared" | "legacy-unregistered"> | "all-missing", string> = {
  "different-units": "两列登记的单位不同。按各自单位并列展示原值，不共轴、不连线，也不换算。",
  "unverified-unit": "只有一列登记了单位，不能核实同一口径。并列展示原值，不共轴、不连线。",
  "incompatible-axis": "两列的指标口径或轴设置不一致。并列展示原值，不共轴、不连线。",
  "all-missing": "两端都没有实测值。保留原记录和登记单位，不绘制数值轴或连线。",
};

function PairedRowLabel({row,index,showDetail}:{row:MetricChartSpec["rows"][number];index:number;showDetail:boolean}){
 const detail=showDetail||row.sourceObservation!==undefined;
 return <><ModelAttributionMark model={row} size={20}/><span className={styles.pairedModelText}>{row.name}{detail&&<>
    <small>{row.provider} · {row.group}</small><small>{row.sourceObservation===undefined?"图中第 "+(index+1)+" 行":"来源记录 "+row.sourceObservation}</small>
  </>}</span></>;
}

function PairedIndependentValues({ spec, compatibility }: {
  spec: MetricChartSpec; compatibility: keyof typeof pairedIndependentNotes;
}) {
  return <section className={styles.pairedIndependent} aria-label="配对原值">
    <p className={styles.pairedNote}>{pairedIndependentNotes[compatibility]}</p>
    <table className={styles.pairedIndependentTable} aria-label="不共轴的配对原值">
      <thead><tr><th scope="col">模型 / 厂商</th>{spec.measures.map(measure => <th key={measure.label} scope="col">
        {measure.label}
        {figureHeaderUnit(measure.label, measure.unit) ? <small>{measure.unit}</small>
          : !measure.unit ? <small>单位未登记</small> : null}
      </th>)}</tr></thead>
      <tbody>{spec.rows.map((row, index) => <tr key={index} data-testid="paired-independent-row">
        <th scope="row"><span className={styles.pairedIndependentModel}>
          <PairedRowLabel row={row} index={index} showDetail/>
        </span></th>
        {spec.measures.map((measure, i) => <td key={measure.label}>
          {row.values[i] === null ? "缺测" : String(row.values[i])}
        </td>)}
      </tr>)}</tbody>
    </table>
  </section>;
}

export function PairedView({ spec, style }: { spec: MetricChartSpec; style?: FigureStyle }) {
  const legendPosition = useLegendPosition();
  const compatibility = pairedAxisCompatibility(spec.measures);
  if (compatibility !== "shared" && compatibility !== "legacy-unregistered") {
    return <PairedIndependentValues spec={spec} compatibility={compatibility} />;
  }
  const colors = providerPalette(style, spec.rows);
  const repeats=new Map<string,number>();
  for(const row of spec.rows)repeats.set(row.name,(repeats.get(row.name)??0)+1);
  const values = spec.rows.flatMap((row) => row.values.filter((value): value is number => value !== null));
  if (!values.length) return <PairedIndependentValues spec={spec} compatibility="all-missing"/>;
  const [min, max] = extent(values);
  const position = (value: number) => 100 * (spec.measures[0].reversed ? max - value : value - min) / (max - min);
  const measureLabel = (measure: MetricChartSpec["measures"][number]) => {
    const unit = figureHeaderUnit(measure.label, measure.unit);
    return unit ? `${measure.label}（${unit}）` : measure.label;
  };
  const legend = <div data-frame-role="legend" className={styles.legend}><span><i className={styles.hollowKey} />{measureLabel(spec.measures[0])}</span><span><i className={styles.filledKey} />{measureLabel(spec.measures[1])}</span><span>{colors ? "同一厂商使用相同色位" : "颜色表示厂商"}</span></div>;
  return <div className={styles.scroll} data-frame-plot-min-width={comparisonTableWidth} tabIndex={style ? 0 : undefined}
    role={style ? "region" : undefined} aria-label={style && "版本配对，含原值和缺测"}>
    {style && <p className={styles.scrollHint} data-export-exclude="true">左右滑动或用方向键查看全部标记和数值</p>}
    {compatibility === "legacy-unregistered" && <p className={`${styles.pairedNote} ${styles.pairedLegacyNote}`}>两列单位均未登记。沿用旧图布局，不表示已经核实同一口径。</p>}
    <div className={styles.table} style={{ minWidth: comparisonTableWidth }}>
      {legendPosition === "top" && legend}
      {spec.rows.map((row, index) => {
        const [first, second] = row.values;
        const color = colors?.get(row.provider) ?? modelBrand(row).color;
        const boxShadow = markRing(style, color);
        const descriptions = spec.measures.map((measure, i) => {
          const value = row.values[i];
          return `${measureLabel(measure)} ${value === null ? "缺测" : formatValue(value, measure.format)}`;
        });
        const distinguish=(repeats.get(row.name)??0)>1||row.sourceObservation!==undefined;
        const identity=distinguish?row.name+" · "+row.provider+" · "+row.group+" · "+(row.sourceObservation===undefined?"图中第 "+(index+1)+" 行":"来源记录 "+row.sourceObservation):row.name;
        const details = `${identity}：${descriptions.join("；")}`;
        return <div className={styles.row} key={index} data-testid="paired-row">
          <strong className={styles.pairedModel}><PairedRowLabel row={row} index={index} showDetail={distinguish}/></strong>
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
      <p className={styles.reference}>指标：{measure.label}{figureHeaderUnit(measure.label, measure.unit) ? "（" + measure.unit + "）" : ""} · {measure.better === "lower" ? "越低越好" : "越高越好"} · {measure.reversed ? "反向轴" : "正向轴"}</p>
      <p className={styles.reference}>虚线：{reference.label} · {formatValue(reference.value, measure.format)}；柱从零开始</p>
      {spec.rows.map((row, index) => {
        const value = row.values[0];
        const color = colors?.get(row.provider) ?? modelBrand(row).color;
        return <div className={styles.row} key={index} data-testid="baseline-row">
          <strong><ModelAttributionMark model={row} size={20} />
            {row.sourceObservation === undefined ? row.name : <span className={styles.baselineModelText}>{row.name}<small>来源记录 {row.sourceObservation}</small></span>}</strong>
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

export function QuarterView({ spec, style }: { spec: XYChartSpec; style?: FigureStyle }) {
  const legendPosition = useLegendPosition();
  const aggregated=useMemo(()=>aggregateNativeQuarterSeries(spec.points,spec.quarterAggregation==="sum"?"sum":"median"),[spec.points,spec.quarterAggregation]);
  const {series:groups,quarters}=aggregated, plan=useMemo(()=>shortQuarterAxes(spec,aggregated),[spec,aggregated]);
  const {plot,full}=useQuarterAxes(plan), axes=full?plan:undefined;
  const colors = style && paints(style, "palette") ? figureRows(style, groups).colors : undefined;
  const series = groups.map((name) => {
    const points = spec.points.filter((point) => point.series === name);
    const providers = [...new Set(points.map((point) => point.provider))];
    const inferredModel = spec.seriesRole === undefined && providers.length === 1 && points.every((point) => point.name === name)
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
  const data=quarters.map(quarter=>{
    const row: {quarter:string;[series:string]:string|number|null}={quarter:quarter.label};
    quarter.values.forEach((value,index)=>{row[`series${index}`]=value;});
    return row;
  });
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
      <div ref={plot} className={styles.quarterPlot} style={{ minWidth: quarterPlotWidth }} data-testid="quarter-plot"
        data-quarter-axis={plan?(axes?"full":"auto"):undefined}>
      {plan && <QuarterAxisProbe plan={plan}/>}
      <ResponsiveContainer width="100%" height="100%"><ComposedChart data={data} margin={quarterMargins}>
        <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray={chartTheme.gridDash} />
        {/* On this measured short metric only, separate the first quarter label from the last Y tick.
            Recharts' tickMargin moves the text, not the plot or the data points. */}
        <XAxis dataKey="quarter" {...(plan?{tickMargin:8}:{})} {...(axes?{ticks:axes.x,interval:0,height:quarterXAxisHeight}:{})} tick={{ ...chartTheme.tick, fill: "var(--muted)" }} tickLine={false} axisLine={false} />
        <YAxis {...(axes?{ticks:axes.y,interval:0,width:quarterYAxisWidth}:{})} domain={axes?[axes.y[0],axes.y[axes.y.length-1]]:isSum ? [(dataMin: number) => Math.min(0, dataMin), (dataMax: number) => Math.max(0, dataMax)] : ["auto", "auto"]} tick={{ ...chartTheme.tick, fill: "var(--muted)" }} tickLine={false} axisLine={false} reversed={spec.y.reversed} tickFormatter={(value: number) => axes?(axes.yt[axes.y.indexOf(value)]??String(value)):formatValue(value, spec.y.format)} label={{ value: plan?.caption??spec.y.label, angle: -90, position: "insideLeft", fill: "var(--ink-secondary)", fontSize: 12 }} />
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
