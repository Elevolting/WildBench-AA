import { figureHeaderUnit } from "../../../shared/figure-frame";
import { useStylePreview } from "./chart-preview";
import { CumulativePaperTool } from "./cumulative-paper-controls";
import type { FigureStyle } from "../../../shared/figure-style";
import { markEdge, markRing } from "./metric-paint";
import { formatExactValue, formatValue, type MetricChartSpec, type MetricRow } from "./chart-spec";
import { cumulativeCounts, rankCorrelation } from "../sample-statistics";
import { usePlotWidth } from "./use-plot-width";
import styles from "./sample-statistics.module.css";

function visibleSamples(spec: MetricChartSpec): MetricRow[] {
  const rows = spec.selection?.map(index => spec.rows[index]) ?? spec.rows;
  return rows.filter(row => !row.hidden);
}

function formatCorrelation(value: number): string {
  if (value === 0) return "0.00";
  const magnitude = Math.abs(value);
  const sign = value < 0 ? "−" : "+";
  if (magnitude < 0.005) return sign + magnitude.toPrecision(2);
  if (magnitude < 1 && magnitude >= 0.995) {
    const digits = Math.min(15, Math.ceil(-Math.log10(1 - magnitude)));
    return sign + magnitude.toFixed(digits);
  }
  return sign + magnitude.toFixed(2);
}

export function CorrelationView({ spec, style }: { spec: MetricChartSpec; style?: FigureStyle }) {
  const rows = visibleSamples(spec);
  return <div className={styles.panel} data-testid="library-correlation">
    <p>按各指标的优选方向计算 Spearman 秩相关。+1 表示排序一致，−1 表示排序相反。同值取平均名次。</p>
    <table className={styles.correlations}>
      <thead><tr><th scope="col">指标对</th><th scope="col">秩相关 ρ</th><th scope="col">共同有值</th></tr></thead>
      <tbody>{spec.measures.flatMap((first, left) => spec.measures.slice(left + 1).map((second, offset) => {
        const right = left + 1 + offset;
        const pairs = rows.flatMap(({ values }) => {
          const a = values[left], b = values[right];
          return a === null || b === null ? [] : [{
            left: first.better === "lower" ? -a : a, right: second.better === "lower" ? -b : b,
          }];
        });
        const rho = rankCorrelation(pairs);
        const color = style && rho !== null ? (rho < 0 ? style.negative : style.positive) : undefined;
        const reason = pairs.length < 3 ? "不足 3 项" : "指标无变异";
        return <tr key={left + "-" + right} data-testid={`correlation-${left}-${right}`}>
          <th scope="row"><span>{first.label}</span><span>{second.label}</span></th>
          <td>{rho === null ? <span>{reason}</span> : <div className={styles.rho}>
            <span className={styles.track} aria-hidden="true"><i style={{
              left: `${50 + Math.min(0, rho) * 50}%`, width: `${Math.abs(rho) * 50}%`,
              backgroundColor: color ?? (rho < 0 ? "var(--correlation-negative)" : "var(--correlation-positive)"),
              boxShadow: color && rho ? markRing(style, color) : undefined,
            }} /></span>
            <strong title={String(rho)}>{formatCorrelation(rho)}</strong>
          </div>}</td>
          <td>{pairs.length} / {rows.length}</td>
        </tr>;
      }))}</tbody>
    </table>
  </div>;
}

export function CumulativeView({ spec, style }: { spec: MetricChartSpec; style?: FigureStyle }) {
  const sample = useStylePreview();
  const rows = visibleSamples(spec);
  const axis = spec.measures[0];
  const values = rows.flatMap(row => row.values[0] === null ? [] : [row.values[0]]);
  const steps = cumulativeCounts(values);
  const { ref, width, measuredWidth } = usePlotWidth(250);
  if (!steps.length) return <div className={styles.panel} ref={ref} data-testid="library-cumulative" data-cumulative-measured-width={measuredWidth || undefined}>
    <p role="status">所选范围内没有「{axis.label}」的有效测量。</p>
  </div>;
  const wholeDates = axis.format === "date" && steps.every(step => step.value % 86400000 === 0);
  const boundLabel = (value: number) => wholeDates ? formatValue(value, "date") : formatExactValue(value, axis.format);
  const first = steps[0].value, last = steps[steps.length - 1].value;
  const transform = (value: number) => {
    if (axis.scale !== "log") return value - first;
    return last < 2 * first ? Math.log1p((value - first) / first) : Math.log(value) - Math.log(first);
  };
  const span = transform(last);
  const plotLeft = 43, plotRight = width - 16;
  const rangeStart = plotLeft + 6, rangeEnd = plotRight - 6;
  const x = (value: number) => {
    const portion = span ? transform(value) / span : 0.5;
    return rangeStart + (rangeEnd - rangeStart) * (axis.reversed ? 1 - portion : portion);
  };
  const path = steps.map(step => `H${x(step.value)} V${184 - 164 * step.count / values.length}`).join(" ");
  const edge = style && markEdge(style, style.accent);
  const start = axis.reversed ? plotRight : plotLeft, end = axis.reversed ? plotLeft : plotRight;
  return <div className={styles.panel} ref={ref} data-testid="library-cumulative" data-cumulative-measured-width={measuredWidth || undefined}>
    <p>纵轴为观测值小于或等于横轴数值的比例。有值 {values.length} / {rows.length} 项{axis.scale === "log" ? "，横轴采用对数刻度" : ""}。</p>
    <svg className={styles.curve} viewBox={`0 0 ${width} 197`} role="img" aria-label={axis.label + "累计分布"}>
      {[0, 25, 50, 75, 100].map(percent => <g key={percent}>
        <line x1={plotLeft} x2={plotRight} y1={184 - 1.64 * percent} y2={184 - 1.64 * percent} />
        <text x={plotLeft - 5} y={188 - 1.64 * percent} textAnchor="end">{percent}%</text>
      </g>)}
      {edge && <path aria-hidden d={`M${start} 184 ${path} H${end}`} style={{ stroke: edge, strokeWidth: 4.4 }} />}
      <path d={`M${start} 184 ${path} H${end}`} style={style && { stroke: style.accent }} />
      {steps.map(step => <circle key={step.value} cx={x(step.value)} cy={184 - 164 * step.count / values.length} r="3" style={style && { fill: style.accent, stroke: edge }}>
        <title>{`${formatExactValue(step.value, axis.format)} · ${step.count}/${values.length}`}</title>
      </circle>)}
    </svg>
    <div className={styles.bounds} data-single={first === last ? "" : undefined}>
      <span>{boundLabel(axis.reversed ? last : first)}</span>
      {last !== first && <span>{boundLabel(axis.reversed ? first : last)}</span>}
    </div>
    <p className={styles.axisTitle}>{axis.label}{figureHeaderUnit(axis.label, axis.unit) ? "（" + axis.unit + "）" : ""} · {axis.better === "lower" ? "越低越好" : "越高越好"} · {axis.reversed ? "反向轴" : "正向轴"}</p>
    <CumulativePaperTool name="thresholds" className={styles.panel}><details className={styles.values} data-export-exclude="true">
      <summary id={sample ? undefined : "library-cumulative-values"}>查看 {steps.length} 个阈值</summary>
      <table><thead><tr><th>阈值</th><th>累计项数</th><th>占比</th></tr></thead>
        <tbody>{steps.map(step => <tr key={step.value}><td>{formatExactValue(step.value, axis.format)}</td><td>{step.count}</td><td>{formatValue(100 * step.count / values.length, "percent")}</td></tr>)}</tbody>
      </table>
    </details></CumulativePaperTool>
  </div>;
}
