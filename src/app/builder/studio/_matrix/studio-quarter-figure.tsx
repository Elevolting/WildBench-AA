"use client";

import { forwardRef, memo, type ComponentType } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatValue,seriesColor } from "../../../../shared/charts/chart-spec";
import type { PublicQuarterProjection } from "../../../../shared/charts/quarter-snapshot";
import { chartTheme } from "../../chart-theme";
import { ordinalSeriesStyle } from "../../chart-library/series-identity";
import { quarterNumber, type QuarterFigurePage } from "./studio-quarter-panel-model";
import styles from "./studio-quarter-protected-panel.module.css";

type PlotProps = { chart: PublicQuarterProjection["chart"]; page: QuarterFigurePage };
function quarterSeriesPaint(page:QuarterFigurePage,index:number){
  const ordinal=page.series.start+index,style=ordinalSeriesStyle(ordinal);
  return {color:seriesColor(ordinal),dash:style.dash==="solid"?undefined:style.dash,symbol:style.symbol};
}
function QuarterSymbol({cx,cy,symbol,color}:{cx:number;cy:number;symbol:"circle"|"square"|"diamond";color:string}){
  if(symbol==="square")return <rect x={cx-3.5} y={cy-3.5} width={7} height={7} fill="white" stroke={color} strokeWidth={2}/>;
  if(symbol==="diamond")return <path d={`M ${cx} ${cy-4.5} L ${cx+4.5} ${cy} L ${cx} ${cy+4.5} L ${cx-4.5} ${cy} Z`} fill="white" stroke={color} strokeWidth={2}/>;
  return <circle cx={cx} cy={cy} r={4} fill="white" stroke={color} strokeWidth={2}/>;
}

/** This renderer only receives aggregated values, never a reconstructed array of native points. */
function QuarterAggregatePlot({ chart, page }: PlotProps) {
  const names = [...page.series.rows], isSum = chart.quarterAggregation === "sum";
  const data = page.rows.map(row => Object.fromEntries([
    ["quarter", row.label], ...row.values.map((value, index) => ["series" + index, value] as const),
  ]));
  return <div className={styles.scroll} aria-label="季度图，可横向滚动" tabIndex={0}>
    <div className={styles.plot} data-testid="quarter-protected-plot">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 14, right: 24, bottom: 20, left: 18 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray={chartTheme.gridDash} />
          <XAxis dataKey="quarter" tick={{ ...chartTheme.tick, fill: "var(--muted)" }} tickLine={false} axisLine={false} />
          <YAxis domain={isSum ? [(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)] : ["auto", "auto"]}
            tick={{ ...chartTheme.tick, fill: "var(--muted)" }} tickLine={false} axisLine={false} reversed={chart.y.reversed}
            tickFormatter={(value: number) => formatValue(value, chart.y.format)} />
          <Tooltip cursor={false} contentStyle={{ backgroundColor: "var(--surface)", borderColor: "var(--line)", color: "var(--ink)" }}
            formatter={value => typeof value === "number" ? formatValue(value, chart.y.format) : "缺测"} />
          {isSum && <ReferenceLine y={0} stroke="var(--ink)" />}
          {names.map((name, i) => {
            const {color,dash,symbol}=quarterSeriesPaint(page,i);
            return isSum ? <Bar key={name} name={name} dataKey={"series" + i} fill={color} stroke={color}
              fillOpacity={dash ? .65 : 1} strokeDasharray={dash} isAnimationActive={false} /> :
              <Line key={name} name={name} dataKey={"series" + i} stroke={color} strokeWidth={2} dot={props=>{const {cx,cy,value}=props;return typeof cx==="number"&&typeof cy==="number"&&value!==null?<QuarterSymbol cx={cx} cy={cy} symbol={symbol} color={color}/>:<g/>;}}
                strokeDasharray={dash} connectNulls={false} isAnimationActive={false} />;
          })}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  </div>;
}

const methodName = { sum: "求和", median: "中位数" } as const;

export const StudioQuarterFigure = memo(forwardRef<HTMLElement, PlotProps & {
  totalObservations: number;
  Plot?: ComponentType<PlotProps>;
}>(function StudioQuarterFigure({ chart, page, totalObservations, Plot = QuarterAggregatePlot }, ref) {
  const { quarters, series } = page;
  const first = page.rows[0]?.label, last = page.rows.at(-1)?.label;
  const included = page.rows.reduce((sum, row) => sum + row.observationCounts.reduce((n, count) => n + count, 0), 0);
  return <article ref={ref} id="studio-quarter-preview" className={styles.figure} aria-label="已保存的季度派生图"
    data-quarter-page={page.key} data-quarter-method={chart.quarterAggregation}>
    <header className={styles.figureHead}>
      <h2>{chart.title}</h2>
      <p data-quarter-author="">{chart.description}</p>
      <p>来源：{chart.source}{chart.referenceUrl !== "#" && <> · {chart.referenceUrl}</>}</p>
      <p data-quarter-method-label=""><strong>UTC 自然季度 · {methodName[chart.quarterAggregation]}</strong>。
        同一系列内按当前原值汇总，样本数及序号均不作权重；空季度留空，原值 0 有效。不计算综合分。</p>
      <p data-quarter-axes="">纵轴：{chart.y.label}{chart.y.unit ? "（" + chart.y.unit + "）" : ""} ·
        {chart.y.better === "lower" ? "越低越好" : "越高越好"}{chart.y.reversed ? " · 纵轴反向" : ""}</p>
      <p data-quarter-figure-range="">图中季度 {quarters.start + 1}–{quarters.end}/{quarters.total}（{first}{first !== last && " 至 " + last}） ·
        系列 {series.start + 1}–{series.end}/{series.total} · 本图计 {included}/{totalObservations} 条原观测。</p>
    </header>
    <ul className={styles.legend} aria-label="当前图中系列">{series.rows.map((name,i)=>{
      const {color,dash,symbol}=quarterSeriesPaint(page,i);
      return <li key={name} data-quarter-series-marker={symbol} data-quarter-series-color={color}>
        <svg width="28" height="12" aria-hidden="true" style={{flexShrink:0}}>
          {chart.quarterAggregation==="sum"?<rect x="2" y="2" width="24" height="8" fill={color} stroke={color} strokeDasharray={dash} fillOpacity={dash?0.65:1}/>:
          <><line x1="1" y1="6" x2="27" y2="6" stroke={color} strokeWidth="2" strokeDasharray={dash}/><QuarterSymbol cx={14} cy={6} symbol={symbol} color={color}/></>}
        </svg>{name}</li>;
    })}</ul>
    {included > 0 ? <Plot chart={chart} page={page} /> :
      <p data-quarter-empty-figure="">本图范围内没有原观测，季度值均留空，不补成 0。</p>}
  </article>;
}));

/** Exact cells are available beyond axis rounding; this reader sits outside PNG capture. */
export function QuarterFigureValues({ page }: { page: QuarterFigurePage }) {
  return <details data-quarter-values="">
    <summary>本图精确季度值与原观测计数</summary>
    <div className={styles.scroll} tabIndex={0} aria-label="精确季度值，可横向滚动">
      <table className={styles.exact}>
        <thead><tr><th scope="col">UTC 季度</th>{page.series.rows.map(name => <th scope="col" key={name}>{name}</th>)}</tr></thead>
        <tbody>{page.rows.map(row => <tr key={row.utcStart}><th scope="row">{row.label}</th>
          {row.values.map((value, i) => <td key={page.series.rows[i]} data-quarter-derived-cell=""
            data-utc-start={row.utcStart} data-quarter-series={page.series.rows[i]} data-observations={row.observationCounts[i]}
            data-value={value === null ? "missing" : Object.is(value, -0) ? "-0" : value}>
            {value === null ? "缺测" : quarterNumber(value)} · {row.observationCounts[i]} 条
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </details>;
}
