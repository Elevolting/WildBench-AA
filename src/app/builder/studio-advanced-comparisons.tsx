"use client";

import { useStylePreview } from "./chart-library/chart-preview";
import { figureSurface } from "./figure-paint";

import type { CSSProperties } from "react";
import { formatValue, type ChartMeasure } from "../../shared/charts/chart-spec";
import type { MatrixPlotControls } from "../../shared/matrix-presentation";
import { normalizeColumn } from "./weighted-ranking";
import { Figure, Mark, segmentColor, type MatrixProps } from "./studio-advanced-comparison-figure";

export { MatrixWinRateMatrixView } from "./studio-matrix-win-rate-view";
export { SingleQuadrantMatrixView } from "./studio-ranking-quadrant-view";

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
