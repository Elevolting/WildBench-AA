import { useStylePreview } from "./chart-preview";
import type { FigureStyle } from "../../../shared/figure-style";
import { markEdge } from "./metric-paint";
import { useEffect, useRef, useState } from "react";

import { formatValue, type MetricChartSpec, type MetricRow, type ValueFormat } from "../../../shared/charts/chart-spec";
import { ModelAttributionMark } from "../model-attribution-mark";
import styles from "./ternary.module.css";

interface Point {
  x: number;
  y: number;
}

type Shares = readonly [number, number, number];
type Composition =
  | { status: "plotted"; shares: Shares }
  | { status: "missing" | "zero" };

interface TernaryRow {
  row: MetricRow;
  index: number;
  result: Composition;
  number: number | null;
}

const vertices = [{ x: 320, y: 40 }, { x: 80, y: 456 }, { x: 560, y: 456 }] as const;
const offsets = [22, 42, 64, 86].flatMap(radius => Array.from({ length: 12 }, (_, i) => ({
  x: radius * Math.sin(i * Math.PI / 6),
  y: radius * Math.cos(i * Math.PI / 6),
})));

function composition(values: readonly (number | null)[]): Composition {
  const [a, b, c] = values;
  if (a == null || b == null || c == null) return { status: "missing" };
  const total = a + b + c;
  return total === 0 ? { status: "zero" } : { status: "plotted", shares: [a / total, b / total, c / total] };
}

function shareLabel(shares: Shares, values: MetricRow["values"], index: number): string {
  if (values[index] === 0) return "0%";
  const percent = (shares[index] * 100).toFixed(2);
  if (percent === "0.00") return "<0.01%";
  if (percent === "100.00" && values.some((value, i) => i !== index && value !== null && value > 0)) {
    return ">99.99%";
  }
  return `${percent}%`;
}

function coordinates(shares: Shares): Point {
  return {
    x: vertices.reduce((sum, vertex, i) => sum + vertex.x * shares[i], 0),
    y: vertices.reduce((sum, vertex, i) => sum + vertex.y * shares[i], 0),
  };
}

function between(start: Point, end: Point, fraction: number): Point {
  return { x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction };
}

function rawValue(value: number, format: ValueFormat): string {
  const display = formatValue(value, format);
  if (Number(display.replace(/[%$,]/g, "")) === value) return display;
  if (format === "usd") return `$${value}`;
  if (format === "percent") return `${value}%`;
  return String(value);
}

function pointLabelPositions(points: readonly Point[]): (Point | undefined)[] {
  const used: Point[] = [];
  return points.map(point => {
    const label = offsets.map(offset => ({ x: point.x + offset.x, y: point.y + offset.y }))
      .find(candidate => candidate.x > 26 && candidate.x < 614 && candidate.y > 38 && candidate.y < 456 &&
        used.every(other => Math.hypot(candidate.x - other.x, candidate.y - other.y) > 27) &&
        points.every(other => Math.hypot(candidate.x - other.x, candidate.y - other.y) > 13));
    if (label) used.push(label);
    return label;
  });
}

export function TernaryView({ spec, style }: { spec: MetricChartSpec; style?: FigureStyle }) {
  const hint = useStylePreview() ? "preview-ternary-hint" : "ternary-scroll-hint";
  const selected = new Set(spec.selection ?? spec.rows.map((_, index) => index));
  const groups = new Map<string, { number: number; position: Point; names: string[] }>();
  const visibleRows=spec.rows.filter((row,i)=>!row.hidden&&selected.has(i));
  const countByName=new Map<string,number>();
  for(const row of visibleRows)countByName.set(row.name,(countByName.get(row.name)??0)+1);
  const identity=(row:MetricRow,index:number)=>({detail:(countByName.get(row.name)??0)>1||row.sourceObservation!==undefined,
    suffix:row.sourceObservation===undefined?"本作品第 "+(index+1)+" 条":"来源记录 "+row.sourceObservation});
  const rows = spec.rows.flatMap<TernaryRow>((row, index) => {
    if (row.hidden || !selected.has(index)) return [];
    const result = composition(row.values);
    if (result.status !== "plotted") return [{ row, index, result, number: null }];
    const key = result.shares.map(value => value.toPrecision(15)).join(",");
    const group = groups.get(key) ?? { number: groups.size + 1, position: coordinates(result.shares), names: [] };
    const label=identity(row,index);
    group.names.push(label.detail?row.name+" · "+row.provider+" · "+row.group+" · "+label.suffix:row.name);
    groups.set(key, group);
    return [{ row, index, result, number: group.number }];
  });
  const points = [...groups.values()];
  const labels = pointLabelPositions(points.map(({ position }) => position));
  const missing = rows.filter(({ result }) => result.status === "missing").length;
  const zeros = rows.filter(({ result }) => result.status === "zero").length;
  const measured = rows.length - missing - zeros;
  const hasRows = rows.length > 0;
  const tableRegion = useRef<HTMLDivElement>(null);
  const detailsTable = useRef<HTMLTableElement>(null);
  const [tableOverflows, setTableOverflows] = useState(false);

  useEffect(() => {
    const region = tableRegion.current;
    const table = detailsTable.current;
    if (!region || !table) return;
    const measure = () => setTableOverflows(region.scrollWidth > region.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    observer.observe(table);
    measure();
    return () => observer.disconnect();
  }, [hasRows]);

  return <div className={styles.view} data-testid="library-ternary">
    <p className={styles.note}>各顶点代表该组成项占比 100%，网格间隔 25 个百分点。叠点共用编号。</p>
    <p className={styles.note} data-testid="ternary-coverage">
      已绘制 {measured}/{rows.length} 项{missing + zeros > 0 && ` · 未绘制：缺测 ${missing} 项、总量为 0 的 ${zeros} 项`}
    </p>
    {points.length > 0 && <svg className={styles.plot} viewBox="0 0 640 505" role="img" aria-label={`${spec.measures[0].componentOf}的三元构成图`}>
      <polygon points={vertices.map(({ x, y }) => `${x},${y}`).join(" ")} fill="var(--control)" stroke="var(--muted)" />
      {vertices.map((vertex, index) => [0.25, 0.50, 0.75].map(fraction => {
        const start = between(vertices[(index + 1) % 3], vertex, fraction);
        const end = between(vertices[(index + 2) % 3], vertex, fraction);
        return <line key={`${index}-${fraction}`} x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke="var(--line)" />;
      }))}
      {vertices.map((vertex, index) => {
        const label = spec.measures[index].label;
        return <text key={label} x={index === 0 ? vertex.x : index === 1 ? 24 : 616}
          y={index === 0 ? 22 : 486} textAnchor={index === 0 ? "middle" : index === 1 ? "start" : "end"}
          className={styles.vertex}><title>{label}</title>{[...label].length > 14 ? [...label].slice(0, 13).join("") + "…" : label}</text>;
      })}
      {points.map(({ number, position, names }, index) => {
        const label = labels[index];
        const badgeWidth = number >= 100 ? 36 : number >= 10 ? 26 : 22;
        return <g key={number} data-ternary-point={number} data-ternary-count={names.length}>
          <title>{`${number} · ${names.join("、")}`}</title>
          {label && <line x1={position.x} y1={position.y} x2={label.x} y2={label.y} stroke="var(--muted)" />}
          <circle cx={position.x} cy={position.y} r={names.length > 1 ? 7 : 5} fill={style?.accent ?? "var(--ink)"} stroke={(style && markEdge(style, style.accent)) ?? "var(--surface)"} strokeWidth={1.5} />
          {label && <g>
            <rect x={label.x - badgeWidth / 2} y={label.y - 10} width={badgeWidth} height={20} rx={7} fill="var(--surface)" stroke="var(--muted)" />
            <text x={label.x} y={label.y + 0.5} textAnchor="middle" dominantBaseline="central" className={styles.pointLabel}>{number}</text>
          </g>}
        </g>;
      })}
    </svg>}
    {!rows.length && <p>暂无可见的已选对象。</p>}
    {hasRows && tableOverflows && <p id={hint} className={styles.note} data-export-exclude="true">
      横向滚动表格可查看其余组成项。
    </p>}
    {hasRows && <div ref={tableRegion} className={styles.scroll} data-frame-plot-min-width={440} tabIndex={0} role="region" aria-label="三元构成明细"
      aria-describedby={tableOverflows ? hint : undefined}>
      <table ref={detailsTable} className={styles.table} aria-label="组成项原值与占比">
        <thead><tr><th scope="col">模型</th><th scope="col">编号</th>
          {spec.measures.map(({ label, unit }) => <th key={label} scope="col">{label}<small>{unit}</small></th>)}
        </tr></thead>
        <tbody>{rows.map(({ row, index, result, number }) => <tr key={index} data-ternary-row={index} data-ternary-status={result.status}>
          <th scope="row"><span className={styles.model}><ModelAttributionMark model={row} size={16} /><span className={styles.modelIdentity}>{row.name}{identity(row,index).detail&&<>
            <small>{row.provider} · {row.group}</small><small>{identity(row,index).suffix}</small></>}</span></span></th>
          <td>{number ?? (result.status === "missing" ? "缺测" : "总量为 0")}
            {number !== null && points[number - 1].names.length > 1 && <small>{points[number - 1].names.length} 项重合</small>}
          </td>
          {row.values.map((value, col) => <td key={col}>
            <strong>{value === null ? "—" : rawValue(value, spec.measures[col].format)}</strong>
            {result.status === "plotted" && <small data-ternary-share={result.shares[col]}>{shareLabel(result.shares, row.values, col)}</small>}
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>}
  </div>;
}
