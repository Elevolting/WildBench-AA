"use client";

import { useStylePreview } from "./chart-library/chart-preview";

import type { FigureStyle } from "../../shared/figure-style";
import { figureSurface } from "./figure-paint";

import { useState, type CSSProperties, type ReactNode } from "react";
import { formatValue, type ChartMeasure, type MetricChartSpec, type MetricRow } from "./chart-library/chart-spec";
import { DISTINCT_PALETTE, resolveModelColor } from "./color-palette";
import type { MatrixPlotControls } from "./matrix-presentation";
import { isMatrixEvaluationMeasure } from "./matrix-store";
import type { CostPlot } from "./_leaderboards/ranking-chart-data";
import { chartLabelsFor, withProvider, type ChartLabel } from "./_leaderboards/ranking-chart-labels";
import { compareMetric, formatSecondaryValue, secondaryMeasure, paretoFrontier, type CostedModel, type SortDirection } from "./model-ranking";
import { normalizeColumn } from "./weighted-ranking";

type MatrixProps = { figureStyle?: FigureStyle; spec: MetricChartSpec; dark: boolean; rowColors: readonly string[] };
type SingleProps = {
  figureStyle?: FigureStyle;
  costPlot: CostPlot;
  setScale: (scale: CostPlot["scale"]) => void;
  metric: string;
  costLabel: string;
  formatLabel: (value: number) => string;
  customColors: Record<string, string>;
  dark: boolean;
  sortDirection: SortDirection;
};

function segmentColor(index: number) {
  return DISTINCT_PALETTE[index] ?? `hsl(${(index * 137.508) % 360}, 59%, 47%)`;
}

function Figure({ title, note, dark, figureStyle, children }: { figureStyle?: FigureStyle; title: string; note: string; dark: boolean; children: ReactNode }) {
  const tokens = figureSurface(dark, figureStyle);
  return <figure aria-label={title} style={{ margin: 0, padding: 18, background: tokens.surface, color: tokens.ink, fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
    <figcaption style={{ marginBottom: 16 }}>
      <strong style={{ fontSize: 19 }}>{title}</strong>
      <div style={{ color: tokens.muted, marginTop: 5, lineHeight: 1.5 }}>{note}</div>
    </figcaption>
    {children}
  </figure>;
}

function Mark({ color }: { color: string }) {
  return <span aria-hidden="true" style={{ display: "inline-block", width: 9, height: 9, borderRadius: "50%", background: color, border: "1px solid currentColor", marginRight: 6 }} />;
}

const legend: CSSProperties = { display: "flex", flexWrap: "wrap", gap: "6px 18px", marginBottom: 14, overflowWrap: "anywhere" };
const rowGrid: CSSProperties = { display: "grid", gridTemplateColumns: "minmax(110px, 1fr) minmax(230px, 2.8fr) minmax(85px, auto)", alignItems: "center", gap: 14, padding: "10px 0" };

function spreadLabel(delta: number, measure: ChartMeasure) {
  if (measure.format === "percent") return `${formatValue(delta, "number")} pp`;
  if (measure.format === "date") return `${formatValue(delta / 86400000, "number")} 天`;
  return formatValue(delta, measure.format);
}

export function MatrixDumbbellView({ spec, dark, figureStyle, rowColors, protagonistIndex }: MatrixProps & { protagonistIndex: number | null }) {
  const tokens = figureSurface(dark, figureStyle);
  const lower = spec.measures.findIndex(m => m.role === "uncertainty" && /下界|lower/i.test(m.label));
  const upper = spec.measures.findIndex(m => m.role === "uncertainty" && /上界|upper/i.test(m.label));
  if (lower >= 0 && upper >= 0) {
    const measure = spec.measures[lower];
    const ends = spec.rows.flatMap(row => [row.values[lower], row.values[upper]]).filter((v): v is number => v != null);
    const minimum = Math.min(...ends);
    const span = Math.max(...ends) - minimum || 1;
    const x = (value: number) => 4 + 292 * (value - minimum) / span;
    return <Figure dark={dark} figureStyle={figureStyle} title="模型测量区间" note={`${measure.label} 至 ${spec.measures[upper].label}，各行共用原始刻度。`}>
      {spec.rows.map((row, index) => {
        const low = row.values[lower], high = row.values[upper];
        return <div key={index} style={rowGrid}>
          <strong>{index === protagonistIndex && "★ "}{row.name}</strong>
          {low == null || high == null || low > high ? <span>区间待核对</span> : <>
            <svg width="100%" height="18" viewBox="0 0 300 18" aria-label={`${row.name}测量区间`}>
              <path d={`M${x(low)} 9H${x(high)} M${x(low)} 3v12 M${x(high)} 3v12`}
                stroke={rowColors[index] ?? tokens.ink} strokeWidth={3} fill="none" />
            </svg>
            <span>{formatValue(low, measure.format)} – {formatValue(high, measure.format)}</span>
          </>}
        </div>;
      })}
    </Figure>;
  }
  return <Figure dark={dark} figureStyle={figureStyle} title="哑铃区间对比图" note="每行独立线性刻度，向右数值增大。Δ 为本行极差，箭头标示优选方向。">
    <div style={legend}>{spec.rows.map((row, i) => <span key={i}><Mark color={rowColors[i] ?? segmentColor(i)} />{i === protagonistIndex && "★ "}{row.name}</span>)}</div>
    <div style={{ overflowX: "auto" }}><div style={{ minWidth: 530 }}>
      {spec.measures.map((measure, col) => {
        const entries = spec.rows.flatMap((row, i) => {
          const value = row.values[col];
          return value == null ? [] : [{ i, value, name: row.name }];
        }).sort((a, b) => a.value - b.value);
        const lo = entries[0]?.value;
        const hi = entries.at(-1)?.value;
        const label = <strong style={{ overflowWrap: "anywhere" }}>{measure.label} {measure.better === "higher" ? "↑" : "↓"}</strong>;
        if (lo === undefined || hi === undefined) return <div key={col} style={rowGrid}>{label}<span>无数据</span><span>Δ —</span></div>;
        const laneEnds: number[] = [];
        const dots = entries.map(entry => {
          const x = hi === lo ? 160 : 12 + (entry.value - lo) / (hi - lo) * 296;
          const free = laneEnds.findIndex(end => x - end >= 22);
          const lane = free < 0 ? laneEnds.length : free;
          laneEnds[lane] = x;
          return { ...entry, x, y: 13 + lane * 20 };
        });
        return <div key={col} style={{ ...rowGrid, borderTop: `1px solid ${tokens.border}` }}>
          {label}
          <div>
            <svg viewBox={`0 0 320 ${laneEnds.length * 20 + 6}`} width="100%" style={{ display: "block" }} role="img" aria-label={measure.label}>
              <line x1={dots[0].x} x2={dots[dots.length - 1].x} y1="13" y2="13" stroke={tokens.baseline} strokeWidth="3" />
              {dots.map(dot => <line key={dot.i} x1={dot.x} x2={dot.x} y1="13" y2={dot.y} stroke={tokens.baseline} />)}
              {dots.map(dot => <g key={dot.i}>
                <title>{dot.name} · {formatValue(dot.value, measure.format)}</title>
                {dot.i === protagonistIndex && <circle cx={dot.x} cy={dot.y} r="10" stroke={tokens.ink} fill={tokens.surface} strokeWidth="1.5" />}
                <circle cx={dot.x} cy={dot.y} r={dot.i === protagonistIndex ? 7 : 5.5} fill={rowColors[dot.i] ?? segmentColor(dot.i)} stroke={tokens.surface} />
              </g>)}
            </svg>
            <div style={{ display: "flex", justifyContent: hi === lo ? "center" : "space-between", fontSize: 11.5, color: tokens.muted }}>
              <span>{formatValue(lo, measure.format)}</span>{hi !== lo && <span>{formatValue(hi, measure.format)}</span>}
            </div>
          </div>
          <div><b>Δ {spreadLabel(hi - lo, measure)}</b>{dots.filter(dot => dot.i === protagonistIndex).map(dot =>
            <div key={dot.i} style={{ fontSize: 11.5, color: tokens.muted }}>★ {formatValue(dot.value, measure.format)}</div>)}</div>
        </div>;
      })}
    </div></div>
  </Figure>;
}

type RecordCount = { wins: number; losses: number; ties: number };
const emptyCount: RecordCount = { wins: 0, losses: 0, ties: 0 };

function headToHead(a: MetricRow, b: MetricRow, measures: readonly ChartMeasure[]): RecordCount {
  let wins = 0, losses = 0, ties = 0;
  measures.forEach((m, i) => {
    if (!isMatrixEvaluationMeasure(m)) return;
    const left = a.values[i], right = b.values[i];
    if (left == null || right == null) return;
    if (left === right) ties++;
    else if (m.better === "higher" ? left > right : left < right) wins++;
    else losses++;
  });
  return { wins, losses, ties };
}

export function MatrixWinRateMatrixView({ spec, dark, figureStyle, rowColors, rowLabels }: MatrixProps & { rowLabels: readonly string[] }) {
  const tokens = figureSurface(dark, figureStyle);
  const cell: CSSProperties = { padding: "9px 12px", textAlign: "center", borderRadius: 4, whiteSpace: "nowrap" };
  function result({ wins, losses, ties }: RecordCount, key: number) {
    const decisions = wins + losses;
    const common = decisions + ties;
    const background = wins === losses ? tokens.subtleSurface : wins > losses ? tokens.positiveBg : tokens.negativeBg;
    return <td key={key} style={{ ...cell, background }}>
      {decisions ? <><b>{Math.round(wins / decisions * 100)}%</b> · {wins} / {decisions}</> : common ? "全平" : "无共同评测"}
      {common > 0 && <small style={{ display: "block", color: tokens.muted }}>{common} 项共有 · {ties} 平</small>}
    </td>;
  }
  return <Figure dark={dark} figureStyle={figureStyle} title="两两胜率矩阵" note="行模型对列模型，按双方都有原值的评测指标计胜负；各项按自身优劣方向比较。胜率 = 胜 /（胜 + 负），共有项包含平局。综合胜率汇总该行所有对手的胜负场次。">
    <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderSpacing: 3, borderCollapse: "separate" }}>
      <thead><tr><th scope="col" style={cell}>模型 / 对手</th>{rowLabels.map((label, i) => <th scope="col" key={i} style={{ padding: 6, minWidth: 82, overflowWrap: "anywhere" }}><Mark color={rowColors[i] ?? segmentColor(i)} />{label}</th>)}<th scope="col" style={cell}>综合胜率</th></tr></thead>
      <tbody>{spec.rows.map((row, i) => {
        const records = spec.rows.map((opponent, j) => i === j ? emptyCount : headToHead(row, opponent, spec.measures));
        const overall = records.reduce((a, b) => ({ wins: a.wins + b.wins, losses: a.losses + b.losses, ties: a.ties + b.ties }), emptyCount);
        return <tr key={i}><th scope="row" style={{ textAlign: "left", minWidth: 100, overflowWrap: "anywhere" }}><Mark color={rowColors[i] ?? segmentColor(i)} />{rowLabels[i]}</th>
          {records.map((record, j) => i === j ? <td key={j} style={cell} aria-label="自身">—</td> : result(record, j))}
          {result(overall, records.length)}
        </tr>;
      })}</tbody>
    </table></div>
  </Figure>;
}

const modes = ["绝对加权贡献", "100% 能力占比"] as const;

export function MatrixStackedBreakdownView({ spec, dark, figureStyle, rowColors, weights, options, onOptionsChange }: MatrixProps & MatrixPlotControls & { weights: readonly number[] }) {
  const sample = useStylePreview();
  const mode = options.breakdownMode === "share" ? modes[1] : modes[0];
  const tokens = figureSurface(dark, figureStyle);
  if (weights.length !== spec.measures.length || weights.some(w => !Number.isFinite(w) || w < 0)) {
    throw new RangeError("每个基准都需要一个有限且非负的权重。");
  }
  const columns = spec.measures.map((m, j) => normalizeColumn(spec.rows, j, m.better));
  const active = weights.filter(w => w > 0).length;
  return <Figure dark={dark} figureStyle={figureStyle} title="能力构成堆叠条" note={`${mode} · 各基准按优选方向归一化至 0–100，同值列计满分。每行按有数据的正权重重新分配，右侧始终显示加权总分。`}>
    {!sample && <div data-export-exclude="true" style={legend}>{modes.map((label, i) => <button type="button" key={label} data-testid={`breakdown-mode-${i}`} aria-pressed={mode === label} onClick={() => onOptionsChange({ breakdownMode: i === 1 ? "share" : "contribution" })}
      style={{ padding: "5px 12px", border: `1px solid ${tokens.border}`, background: tokens.surface, color: tokens.ink, borderRadius: 6, fontSize: 12, fontWeight: mode === label ? 700 : 400 }}>{label}</button>)}</div>}
    <div style={legend}>{spec.measures.map((m, j) => <span key={j}><Mark color={segmentColor(j)} />{m.label} <small>×{weights[j]}</small></span>)}</div>
    <div style={{ overflowX: "auto" }}><div style={{ minWidth: 490 }}>
      {spec.rows.map((row, i) => {
        const included = columns.flatMap((column, j) => column[i] != null && weights[j] > 0 ? [j] : []);
        const mass = included.reduce((sum, j) => sum + weights[j], 0);
        const parts = included.map(j => ({ j, value: Number(columns[j][i]) * (weights[j] / mass) * 100 }));
        const total = parts.reduce((sum, p) => sum + p.value, 0);
        const scale = mode === modes[0] ? 100 : total;
        return <div key={i} style={{ ...rowGrid, borderTop: `1px solid ${tokens.border}` }}>
          <strong style={{ overflowWrap: "anywhere" }}><Mark color={rowColors[i] ?? segmentColor(i)} />{row.name}</strong>
          <div style={{ display: "flex", background: tokens.subtleSurface, borderRadius: `0 ${tokens.barRadius}px ${tokens.barRadius}px 0`, overflow: "hidden", height: 23, alignItems: "stretch" }}>
            {parts.filter(p => p.value > 0).map(({ j, value }, index, visible) => <span key={j} title={`${spec.measures[j].label} · ${value.toFixed(2)} 分`}
              style={{ width: `${value / scale * 100}%`, background: segmentColor(j), borderRadius: index === visible.length - 1 ? `0 ${tokens.barRadius}px ${tokens.barRadius}px 0` : 0, borderRight: `1px solid ${tokens.surface}`, boxSizing: "border-box" }} />)}
            {!total && <small style={{ paddingLeft: 6, alignSelf: "center", color: tokens.muted }}>{!mass ? "无有效权重" : "零贡献"}</small>}
          </div>
          <div><b>{mass ? total.toFixed(1) : "—"}</b><small style={{ color: tokens.muted, display: "block" }}>覆盖 {included.length}/{active}</small></div>
        </div>;
      })}
    </div></div>
  </Figure>;
}

function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return (sorted[middle] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2;
}


type QuadrantPoint = { row: CostedModel; label: ChartLabel; x: number; y: number; i: number; q: number; color: string };
type LabelBox = { x: number; y: number; width: number; height: number };
const plot = { left: 72, right: 900, top: 28, bottom: 412 };

function roundCoord(n: number) {
  return Math.round(n * 100) / 100;
}

function quadrantLabels(points: readonly QuadrantPoint[], candidates: readonly QuadrantPoint[]) {
  const occupied: LabelBox[] = points.map(({ x, y }) => ({ x: x - 7, y: y - 7, width: 14, height: 14 }));
  const offsets = [0, ...Array.from({ length: Math.ceil((plot.bottom - plot.top) / 16) }, (_, i) => (i + 1) * 16).flatMap(d => [-d, d])];
  return candidates.flatMap(point => {
    const width = 8 + Array.from(point.label.compact).reduce((sum, ch) => sum + (/[^\x00-\x7F]|[MW@]/u.test(ch) ? 12 : 8), 0);
    for (let shift = 0; shift < plot.right - plot.left; shift += width + 8) {
      for (const offset of offsets) {
        for (const start of [point.x + 8 + shift, point.x - width - 8 - shift, point.x - width / 2 + shift]) {
          const box = { x: roundCoord(Math.max(plot.left, Math.min(start, plot.right - width))), y: roundCoord(point.y + offset - 8), width, height: 16 };
          if (box.x + width > plot.right || box.y < plot.top + 22 || box.y + box.height > plot.bottom - 22) continue;
          if (occupied.some(b => box.x < b.x + b.width && b.x < box.x + width && box.y < b.y + b.height && b.y < box.y + box.height)) continue;
          occupied.push(box);
          return [{ point, box }];
        }
      }
    }
    return [];
  });
}

function axisTicks(low: number, high: number) {
  if (low === high) return [low];
  const target = (high - low) / 5;
  const base = 10 ** Math.floor(Math.log10(target));
  const step = ([1, 2, 5, 10].find(n => n * base >= target) ?? 10) * base;
  const first = Math.ceil(low / step);
  return Array.from({ length: Math.floor(high / step) - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

export function SingleQuadrantMatrixView({ costPlot, setScale, metric, costLabel, formatLabel, customColors, dark, figureStyle, sortDirection }: SingleProps) {
  const sample = useStylePreview();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const tokens = figureSurface(dark, figureStyle);
  const { rows, scale, hiddenZeroCount } = costPlot;
  const lowIsBetter = sortDirection === "asc";
  const secondaryName = { currency: "成本", token: "输出量", other: "副轴值" }[secondaryMeasure(costLabel).kind];
  const quadrants = [
    `低${secondaryName} · 指标较优`, `高${secondaryName} · 指标较优`,
    `低${secondaryName} · 指标待改善`, `高${secondaryName} · 指标待改善`,
  ];
  const axisValues = rows.length ? rows : [{ cost: 0, score: 0 }];
  const costs = axisValues.map(row => row.cost), scores = axisValues.map(row => row.score);
  const medianCost = median(costs), medianScore = median(scores);
  const transform = (cost: number) => scale === "log" && cost > 0 ? Math.log10(cost) : cost;
  const minCost = Math.min(...costs), maxCost = Math.max(...costs);
  const lowX = transform(minCost), highX = transform(maxCost);
  const lowY = Math.min(...scores), highY = Math.max(...scores);
  const x = (cost: number) => roundCoord(plot.left + 12 + (lowX === highX ? .5 : (transform(cost) - lowX) / (highX - lowX)) * (plot.right - plot.left - 24));
  const y = (score: number) => roundCoord(plot.bottom - 40 - (lowY === highY ? .5 : (score - lowY) / (highY - lowY)) * (plot.bottom - plot.top - 80));
  const midX = x(medianCost), midY = y(medianScore);
  const fills = [
    dark ? "rgba(34, 197, 94, 0.12)" : "rgba(34, 197, 94, 0.09)",
    dark ? "rgba(148, 163, 184, 0.08)" : figureStyle ? tokens.subtleSurface : "#f8fafc", tokens.surface,
    dark ? "rgba(248, 113, 113, 0.08)" : "rgba(239, 68, 68, 0.04)",
  ];
  const modelLabels = chartLabelsFor(rows);
  const points = rows.map((row, i) => ({
    label: modelLabels[i],
    row, i, x: x(row.cost), y: y(row.score), q: (compareMetric(row.score, medianScore, sortDirection) <= 0 ? 0 : 2) + (row.cost <= medianCost ? 0 : 1),
    color: "color" in row && typeof row.color === "string" ? row.color : resolveModelColor(row, i, "provider", {}, customColors, [], dark),
  }));
  const frontier = new Set(paretoFrontier(rows, sortDirection, "asc"));
  const candidates = new Set([...points.filter(p => frontier.has(p.row)),
    ...[...points].sort((a, b) => compareMetric(a.row.score, b.row.score, sortDirection) || a.row.cost - b.row.cost).slice(0, 6),
    ...[...points].sort((a, b) => a.row.cost - b.row.cost || compareMetric(a.row.score, b.row.score, sortDirection)).slice(0, 6)]);
  const labels = quadrantLabels(points, [...candidates]);
  const logTicks = scale === "log" && minCost > 0 ? Array.from({ length: Math.floor(Math.log10(maxCost)) - Math.floor(Math.log10(minCost)) + 1 }, (_, i) =>
    [1, 2, 5].map(n => Number((n * 10 ** (Math.floor(Math.log10(minCost)) + i)).toPrecision(12)))).flat()
    .filter(tick => tick >= minCost && tick <= maxCost) : [];
  const costTicks = scale === "log" && logTicks.length ? logTicks.filter((_, i) => i % Math.ceil(logTicks.length / 9) === 0) : axisTicks(minCost, maxCost);
  const details = (p: QuadrantPoint) => `${withProvider(p.label, p.row.provider)} · ${metric} ${formatLabel(p.row.score)} · ${costLabel} ${formatSecondaryValue(p.row.cost, costLabel)} · ${quadrants[p.q]}`;
  const active = activeIndex === null ? undefined : points[activeIndex];
  const note = rows.length
    ? `${rows.length}/${costPlot.total} 个模型在图中。横轴中位数 ${formatSecondaryValue(medianCost, costLabel)}，主指标中位数 ${formatLabel(medianScore)}。压线计入低${secondaryName}侧及指标较优侧。`
    : "当前尺度没有可绘制的已知横轴数值。";
  return <Figure dark={dark} figureStyle={figureStyle} title="性价比四象限矩阵" note={hiddenZeroCount ? `${note} 对数轴省略 ${hiddenZeroCount} 条零值记录，切换线性尺度可查看。` : note}>
    {!sample && <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 8 }} data-export-exclude="true">
      <select id="studio-quadrant-scale" aria-label="成本轴刻度" value={scale} onChange={event => setScale(event.target.value === "log" ? "log" : "linear")}
        style={{ background: tokens.surface, color: tokens.ink, border: `1px solid ${tokens.border}`, borderRadius: 6, padding: "5px 8px" }}>
        <option value="log">对数成本轴</option><option value="linear">线性成本轴</option>
      </select>
      {active && <span data-testid="studio-quadrant-active" role="status" style={{ background: tokens.subtleSurface, color: tokens.ink, borderRadius: 16, padding: "4px 10px", overflowWrap: "anywhere" }}><Mark color={active.color} />{details(active)}</span>}
    </div>}
    {!!rows.length && <div data-figure-pan={sample || undefined} style={{ overflowX: "auto" }}><svg role="group" aria-label={`${metric} 与 ${costLabel} 四象限散点图`} viewBox="0 0 924 464" style={{ display: "block", width: "100%", minWidth: 620 }}>
      <text x={plot.left} y="16" fontSize="12" fill={tokens.ink}>{metric}（越{lowIsBetter ? "低" : "高"}越好）</text>
      {quadrants.map((q, i) => {
        const left = i % 2 === 0 ? plot.left : midX, right = i % 2 === 0 ? midX : plot.right;
        const onTop = (i < 2) !== lowIsBetter;
        const top = onTop ? plot.top : midY, bottom = onTop ? midY : plot.bottom;
        return <g key={q}><rect x={left} y={top} width={roundCoord(right - left)} height={roundCoord(bottom - top)} fill={fills[i]} />
          {right - left > 100 && <text x={roundCoord(left + 8)} y={onTop ? plot.top + 16 : plot.bottom - 8} fontSize="12" fill={tokens.muted}>{q}</text>}</g>;
      })}
      <path d={`M${plot.left} ${midY}H${plot.right} M${midX} ${plot.top}V${plot.bottom}`} stroke={tokens.baseline} strokeDasharray={tokens.gridDash} />
      <path d={`M${plot.left} ${plot.top}V${plot.bottom}H${plot.right}`} stroke={tokens.baseline} fill="none" />
      {costTicks.map(tick => <g key={tick}><line x1={x(tick)} x2={x(tick)} y1={plot.bottom} y2={plot.bottom + 4} stroke={tokens.baseline} />
        <text x={x(tick)} y={plot.bottom + 18} textAnchor="middle" fontSize="12" fill={tokens.muted}>{formatSecondaryValue(tick, costLabel)}</text></g>)}
      {axisTicks(lowY, highY).map(tick => <g key={tick}><line x1={plot.left - 4} x2={plot.left} y1={y(tick)} y2={y(tick)} stroke={tokens.baseline} />
        <text x={plot.left - 8} y={roundCoord(y(tick) + 4)} textAnchor="end" fontSize="12" fill={tokens.muted}>{formatLabel(tick)}</text></g>)}
      {labels.map(({ point, box }) => {
        const left = box.x + box.width <= point.x;
        return <text key={point.i} data-testid={`studio-quadrant-label-${point.i}`}
          x={roundCoord(left ? box.x + box.width - 4 : box.x + 4)} y={roundCoord(box.y + 12)} textAnchor={left ? "end" : "start"}
          fontSize="11" fill={tokens.ink} stroke={tokens.surface} paintOrder="stroke" strokeWidth={2.4} strokeLinejoin="round"
          onPointerEnter={sample ? undefined : () => setActiveIndex(point.i)} onPointerLeave={sample ? undefined : () => setActiveIndex(null)}>{point.label.compact}</text>;
      })}
      {points.map(p => <g key={p.i} data-testid={`studio-quadrant-point-${p.i}`} data-row-id={p.row.rowId} tabIndex={sample ? undefined : 0} aria-label={details(p)} onFocus={sample ? undefined : () => setActiveIndex(p.i)} onBlur={sample ? undefined : () => setActiveIndex(null)}
        onPointerEnter={sample ? undefined : () => setActiveIndex(p.i)} onPointerLeave={sample ? undefined : () => setActiveIndex(null)}>
        <title>{details(p)}</title><circle cx={p.x} cy={p.y} r="8" fill="transparent" />
        <circle cx={p.x} cy={p.y} r={4.5} fill={p.color} stroke={tokens.surface} strokeWidth="1.5" />
        {p.i === activeIndex && <circle data-export-exclude="true" pointerEvents="none" cx={p.x} cy={p.y} r={6} fill={p.color} stroke={tokens.surface} strokeWidth="1.5" />}
      </g>)}
      <text x={plot.right} y="454" textAnchor="end" fontSize="12" fill={tokens.ink}>{costLabel}（{scale === "log" ? "对数" : "线性"}） →</text>
    </svg></div>}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4, marginTop: 9 }}>
      {quadrants.map((q, i) => <div key={q} style={{ padding: "7px 8px", background: fills[i] }}><b>{points.filter(p => p.q === i).length}</b> <small>{q}</small></div>)}
    </div>
  </Figure>;
}
