import { nativeAxisSummary, nativeExactValue } from "../../../shared/charts/native-unit-display";
import { paintValue, type FigureStyle } from "../../../shared/figure-style";
import { histogramCounts, histogramDensityCaption, histogramRectangles } from "../../../shared/charts/histogram";
import { type HistogramChartSpec } from "../../../shared/charts/chart-spec";
import { markEdge } from "./metric-paint";
import styles from "./histogram.module.css";

/** This is a projection of the actual template observations, not a generic icon. */
export function HistogramThumbnail({ spec }: { spec: HistogramChartSpec }) {
  const { bins } = histogramCounts(spec.edges, spec.rows.map(row => row.value));
  return <svg viewBox="0 0 640 190" aria-hidden="true" focusable="false" className={styles.thumbnail}>
    {histogramRectangles(spec.edges, spec.measure.reversed, bins).map((geometry, i) => <rect key={i} {...geometry} fill="currentColor" />)}
  </svg>;
}

export function HistogramView({ spec, style }: { spec: HistogramChartSpec; style?: FigureStyle }) {
  const { measure, edges } = spec;
  const counts = histogramCounts(edges, spec.rows.map(r => r.value));
  const { bins, below, above, missing, total } = counts;
  const shapes = histogramRectangles(spec.edges, spec.measure.reversed, bins);
  const format = (v: number) => nativeExactValue(v, measure);
  const ink = paintValue(style, "accent") ?? "#7c3aed";
  const edge = markEdge(style, ink) ?? "currentColor";
  const bracket = (bin: typeof bins[number]) => "[" + format(bin.low) + ", " + format(bin.high) + (bin.closedRight ? "]" : ")");
  const unit = measure.unit ? "（" + measure.unit + "）" : "";
  const indexOrder = bins.map((_, i) => i);
  if (measure.reversed) indexOrder.reverse();
  return <section className={styles.chart} aria-label="自定义直方图" data-testid="editable-histogram">
    <p>{nativeAxisSummary(measure)} · {measure.better === "lower" ? "越低越好" : "越高越好"} · {measure.reversed ? "横轴反向" : "横轴正向"}</p>
    <p>{histogramDensityCaption(counts,shapes)}</p>
    <svg className={styles.plot} viewBox="0 0 640 190" role="img" aria-label="频数密度直方图，精确区间与频数见下表">
      <title>{`${spec.title}：频数密度`}</title>
      <path d="M8 8 V178 H632" fill="none" stroke="currentColor" />
      {bins.map((bin, i) => <rect key={i} {...shapes[i]}
        stroke={edge} strokeWidth="0.8" fill={ink}><title>{`${bracket(bin)}：${bin.count} 项`}</title></rect>)}
    </svg>
    <div className={styles.ends}><span>{format(edges[measure.reversed ? edges.length - 1 : 0])}</span>
      <span>{format(edges[measure.reversed ? 0 : edges.length - 1])}</span></div>
    <p>全部 {total} · 箱内 {total - below - above - missing} · 小于首界 {below} · 大于末界 {above} · 缺测 {missing}</p>
    <div className={styles.binDetail}><table className={styles.bins} data-png-measure-table=""><caption>分箱明细：左闭右开，最后一箱含右界</caption>
      <thead><tr><th scope="col">数值区间{unit}</th><th scope="col">频数（项）</th></tr></thead>
      <tbody>{indexOrder.map(i => <tr key={i}><th scope="row">{bracket(bins[i])}</th><td>{bins[i].count}</td></tr>)}</tbody>
    </table></div>
  </section>;
}
