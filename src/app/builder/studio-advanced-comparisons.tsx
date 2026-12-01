"use client";

import { chartSurfaceTokens } from "./chart-theme";

import { useState, type CSSProperties, type ReactNode } from "react";
import { formatValue, type ChartMeasure, type MetricChartSpec, type MetricRow } from "./chart-library/chart-spec";
import { DISTINCT_PALETTE, resolveModelColor } from "./color-palette";
import { positiveCostModels, type RankedModel } from "./model-ranking";
import { normalizeColumn } from "./weighted-ranking";

type MatrixProps = { spec: MetricChartSpec; dark: boolean; rowColors: readonly string[] };
type SingleProps = {
  models: readonly RankedModel[];
  metric: string;
  costLabel: string;
  formatLabel: (value: number) => string;
  customColors: Record<string, string>;
  dark: boolean;
};

function segmentColor(index: number) {
  return DISTINCT_PALETTE[index] ?? `hsl(${(index * 137.508) % 360}, 59%, 47%)`;
}

function Figure({ title, note, dark, children }: { title: string; note: string; dark: boolean; children: ReactNode }) {
  const tokens = chartSurfaceTokens(dark);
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

export function MatrixDumbbellView({ spec, dark, rowColors, protagonistIndex }: MatrixProps & { protagonistIndex: number | null }) {
  const tokens = chartSurfaceTokens(dark);
  return <Figure dark={dark} title="哑铃区间对比图" note="每行独立线性刻度，向右数值增大。Δ 为本行极差，箭头标示优选方向。">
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
    const left = a.values[i], right = b.values[i];
    if (left == null || right == null) return;
    if (left === right) ties++;
    else if (m.better === "higher" ? left > right : left < right) wins++;
    else losses++;
  });
  return { wins, losses, ties };
}

export function MatrixWinRateMatrixView({ spec, dark, rowColors }: MatrixProps) {
  const tokens = chartSurfaceTokens(dark);
  const cell: CSSProperties = { padding: "9px 12px", textAlign: "center", borderRadius: 4, whiteSpace: "nowrap" };
  function result({ wins, losses, ties }: RecordCount, key: number) {
    const decisions = wins + losses;
    const background = wins === losses ? tokens.subtleSurface : wins > losses ? tokens.positiveBg : tokens.negativeBg;
    return <td key={key} style={{ ...cell, background }}>
      {decisions ? <><b>{Math.round(wins / decisions * 100)}%</b> · {wins}-{losses}</> : ties ? "全平 · 0-0" : "无交集"}
      {ties > 0 && <small style={{ display: "block", color: tokens.muted }}>{ties} 平</small>}
    </td>;
  }
  return <Figure dark={dark} title="两两胜率矩阵" note="行模型对列模型，按共同基准的优选方向计胜负。胜率 = 胜 /（胜 + 负），平局单列。综合胜率汇总该行所有对手的胜负场数。">
    <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderSpacing: 3, borderCollapse: "separate" }}>
      <thead><tr><th scope="col" style={cell}>模型 / 对手</th>{spec.rows.map((row, i) => <th scope="col" key={i} style={{ padding: 6, minWidth: 82, overflowWrap: "anywhere" }}><Mark color={rowColors[i] ?? segmentColor(i)} />{row.name}</th>)}<th scope="col" style={cell}>综合胜率</th></tr></thead>
      <tbody>{spec.rows.map((row, i) => {
        const records = spec.rows.map((opponent, j) => i === j ? emptyCount : headToHead(row, opponent, spec.measures));
        const overall = records.reduce((a, b) => ({ wins: a.wins + b.wins, losses: a.losses + b.losses, ties: a.ties + b.ties }), emptyCount);
        return <tr key={i}><th scope="row" style={{ textAlign: "left", minWidth: 100, overflowWrap: "anywhere" }}><Mark color={rowColors[i] ?? segmentColor(i)} />{row.name}</th>
          {records.map((record, j) => i === j ? <td key={j} style={cell} aria-label="自身">—</td> : result(record, j))}
          {result(overall, records.length)}
        </tr>;
      })}</tbody>
    </table></div>
  </Figure>;
}

const modes = ["绝对加权贡献", "100% 能力占比"] as const;

export function MatrixStackedBreakdownView({ spec, dark, rowColors, weights }: MatrixProps & { weights: readonly number[] }) {
  const [mode, setMode] = useState<typeof modes[number]>(modes[0]);
  const tokens = chartSurfaceTokens(dark);
  if (weights.length !== spec.measures.length || weights.some(w => !Number.isFinite(w) || w < 0)) {
    throw new RangeError("每个基准都需要一个有限且非负的权重。");
  }
  const columns = spec.measures.map((m, j) => normalizeColumn(spec.rows, j, m.better));
  const active = weights.filter(w => w > 0).length;
  return <Figure dark={dark} title="能力构成堆叠条" note={`${mode} · 各基准按优选方向归一化至 0–100，同值列计满分。每行按有数据的正权重重新分配，右侧始终显示加权总分。`}>
    <div data-export-exclude="true" style={legend}>{modes.map((label, i) => <button type="button" key={label} data-testid={`breakdown-mode-${i}`} aria-pressed={mode === label} onClick={() => setMode(label)}
      style={{ padding: "5px 12px", border: `1px solid ${tokens.border}`, background: tokens.surface, color: tokens.ink, borderRadius: 6, fontSize: 12, fontWeight: mode === label ? 700 : 400 }}>{label}</button>)}</div>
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

const quadrants = ["甜点性价比之王", "旗舰高质高价", "轻量经济型", "待优化区间"] as const;

export function SingleQuadrantMatrixView({ models, metric, costLabel, formatLabel, customColors, dark }: SingleProps) {
  const tokens = chartSurfaceTokens(dark);
  const rows = positiveCostModels([...models]);
  if (!rows.length) return <Figure dark={dark} title="性价比四象限矩阵" note="至少需要一个成本大于零的模型。">{null}</Figure>;
  const costs = rows.map(row => row.cost), scores = rows.map(row => row.score);
  const midX = median(costs), midY = median(scores);
  const radiusX = Math.max(...costs.map(c => Math.abs(c - midX))) || 1;
  const radiusY = Math.max(...scores.map(s => Math.abs(s - midY))) || 1;
  const sorted = rows.map((row, i) => ({
    row, i, q: (row.score >= midY ? 0 : 2) + (row.cost <= midX ? 0 : 1),
    color: "color" in row && typeof row.color === "string" ? row.color : resolveModelColor(row, i, "provider", {}, customColors, [], dark),
  })).sort((a, b) => b.row.score - a.row.score || a.i - b.i);
  // Reserve one external label lane per model. Even coincident observations retain their identities.
  const glyphWidth = (name: string) => Array.from(name).reduce((w, ch) => w + (ch.codePointAt(0)! > 127 ? 13 : 10), 0);
  const rail = Math.max(98, ...rows.map(r => glyphWidth(r.name) + 18));
  const plotWidth = 440, width = rail + plotWidth + 22;
  const top = 26, height = Math.max(280, rows.length * 19 + 58), bottom = top + height;
  const middleX = plotWidth / 2 + 8, middleY = top + height / 2;
  const fills = [tokens.positiveBg, tokens.subtleSurface, tokens.surface, tokens.negativeBg];
  const points = sorted.map((p, idx) => ({
    ...p, x: middleX + (p.row.cost - midX) / radiusX * (plotWidth / 2 - 13),
    y: middleY - (p.row.score - midY) / radiusY * (height / 2 - 32),
    labelY: top + 23 + idx * (height - 46) / Math.max(1, rows.length - 1),
  }));
  return <Figure dark={dark} title="性价比四象限矩阵" note={`${rows.length}/${models.length} 个模型有正成本。成本中位数 ${formatValue(midX, "number")}，得分中位数 ${formatLabel(midY)}。压线计入低成本侧、高得分侧。`}>
    <div style={{ overflowX: "auto" }}><svg role="img" aria-label={`${metric} 与 ${costLabel} 四象限散点图`} viewBox={`0 0 ${width} ${bottom + 36}`} style={{ display: "block", width: "100%", minWidth: width }}>
      <text x="8" y="15" fontSize="12" fill={tokens.ink}>{metric} ↑</text>
      {quadrants.map((q, i) => {
        const x = i % 2 === 0 ? 8 : middleX, y = i < 2 ? top : middleY;
        return <g key={q}><rect x={x} y={y} width={plotWidth / 2} height={height / 2} fill={fills[i]} />
          <text x={x + 8} y={i < 2 ? top + 18 : bottom - 9} fontSize="12" fill={tokens.muted}>{q}</text></g>;
      })}
      <path d={`M8 ${middleY}h${plotWidth} M${middleX} ${top}v${height}`} stroke={tokens.grid} strokeDasharray={tokens.gridDash} fill="none" />
      {points.map(p => <path key={p.i} d={`M${p.x} ${p.y} L${plotWidth + 16} ${p.labelY}`} stroke={tokens.muted} opacity=".45" fill="none" />)}
      {points.map(p => <g key={p.i}><title>{p.row.name} · {metric} {formatLabel(p.row.score)} · {costLabel} {formatValue(p.row.cost, "number")}</title>
        <circle cx={p.x} cy={p.y} r="5" fill={p.color} stroke={tokens.ink} strokeWidth="1" />
        <circle cx={plotWidth + 19} cy={p.labelY} r="3.5" fill={p.color} stroke={tokens.ink} strokeWidth=".6" />
        <text x={plotWidth + 27} y={p.labelY + 4} fontSize="12" fill={tokens.ink}>{p.row.name}</text></g>)}
      <text x="8" y={bottom + 22} fontSize="12" fill={tokens.ink}>{costLabel} →</text>
    </svg></div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4, marginTop: 9 }}>
      {quadrants.map((q, i) => <div key={q} style={{ padding: "7px 8px", background: fills[i] }}><b>{points.filter(p => p.q === i).length}</b> <small>{q}</small></div>)}
    </div>
  </Figure>;
}
