import { useState } from "react";
import { useStylePreview } from "./chart-library/chart-preview";
import { figureSurface } from "./figure-paint";
import { Figure, Mark } from "./studio-advanced-comparison-figure";
import type { FigureStyle } from "../../shared/figure-style";
import { resolveModelColor } from "./color-palette";
import type { CostPlot } from "./_leaderboards/ranking-chart-data";
import { chartLabelsFor, withProvider, type ChartLabel } from "./_leaderboards/ranking-chart-labels";
import { compareMetric, formatSecondaryValue, secondaryMeasure, paretoFrontier, type CostedModel, type SortDirection } from "./model-ranking";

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
