"use client";

import { useStylePreview } from "./chart-library/chart-preview";
import { MatrixImageNotice } from "./studio/_matrix/matrix-image-notice";
import { modelBrand } from "./model-brand";
import { useId } from "react";
import type { MatrixPlotControls } from "./matrix-presentation";
import { formatValue, type MetricChartSpec, type ValueFormat } from "./chart-library/chart-spec";
import { figureSurface } from "./figure-paint";
import type { FigureStyle } from "../../shared/figure-style";
import { CenteredSvgModelAttribution } from "./svg-model-attribution";
import type { MatrixOverlayPair } from "./matrix-store";
import { gainIssue } from "./matrix-chart-compatibility";

interface OverlayProps extends MatrixPlotControls {
  figureStyle?: FigureStyle;
  spec: MetricChartSpec;
  dark: boolean;
  rowColors: readonly string[];
  protagonistIndex: number | null;
  pair: MatrixOverlayPair;
  onPairChange: (pair: MatrixOverlayPair) => void;
}

const sortLabels = {
  upper: "按增强分降序",
  base: "按基础分降序",
  gain: "按差值 Δ 降序",
  original: "原顺序",
} as const;

function roundCoord(value: number): number {
  return Math.round(value * 100) / 100;
}

function scoreLabel(value: number, format: ValueFormat): string {
  return format === "percent" ? `${value.toFixed(1)}%` : formatValue(value, format);
}

export function MatrixOverlayGainView({ spec, dark, figureStyle, rowColors, protagonistIndex, pair, onPairChange, options: settings, onOptionsChange }: OverlayProps) {
  const sample = useStylePreview();
  const sort = settings.overlaySort ?? "upper";
  const hatch = useId();
  const plotHatch = useId();
  const tokens = figureSurface(dark, figureStyle);
  if (spec.measures.length < 2) return <p style={{ color: tokens.ink }}>双层增益柱图需要至少 2 列对比基准（如 Pass@1 与 Cons@N）。</p>;

  const { base: baseIndex, enhanced: upperIndex } = pair;
  const baseMeasure = spec.measures[baseIndex];
  const upperMeasure = spec.measures[upperIndex];
  const issue = gainIssue(spec.measures, pair);
  const pairs = issue ? [] : spec.rows.flatMap((row, index) => {
    const base = row.values[baseIndex];
    const upper = row.values[upperIndex];
    return base == null || upper == null ? [] : [{ row, index, base, upper, gain: upper - base }];
  });
  const bars = sort === "original" ? pairs : [...pairs].sort((a, b) => b[sort] - a[sort]);
  const min = Math.min(0, ...pairs.map(pair => Math.min(pair.base, pair.upper)));
  const max = Math.max(0, ...pairs.map(pair => Math.max(pair.base, pair.upper)));
  const ceiling = max === min ? 1 : max;
  const y = (value: number) => roundCoord(48 + (ceiling - value) / (ceiling - min) * 218);
  const baseline = y(0);
  const rotated = bars.length > 8;
  const longest = Math.max(0, ...bars.map(({ row }) => [...row.name].length));
  const ticks = Array.from({ length: 6 }, (_, i) => min + (ceiling - min) * i / 5);
  const left = Math.max(52, ...ticks.map(value => formatValue(value, baseMeasure.format).length * 8 + 12),
    rotated ? longest * 6 : 0);
  const slot = rotated ? 98 : 114;
  const width = Math.max(540, left + slot * bars.length + 12);
  const step = (width - left - 12) / Math.max(1, bars.length);
  const labelY = 305;
  const height = labelY + (rotated ? longest * 9 + 16 : Math.ceil(longest / 10) * 16 + 24);
  const controlStyle = { color: tokens.ink, background: tokens.surface, border: `1px solid ${tokens.border}` };
  const options = spec.measures.map((measure, index) => <option key={index} value={index}>{measure.label}</option>);

  return (
    <section style={{ color: tokens.ink, fontFamily: tokens.bodyFont }}>
      {!sample && <div data-export-exclude="true" style={{ ...controlStyle, display: "flex", flexWrap: "wrap", gap: 16, padding: 10 }}>
        <label>基础列 (Base) <select id="studio-overlay-base" style={controlStyle} value={baseIndex} onChange={e => onPairChange({ ...pair, base: Number(e.target.value) })}>{options}</select></label>
        <label>增强列 (Enhanced) <select id="studio-overlay-upper" style={controlStyle} value={upperIndex} onChange={e => onPairChange({ ...pair, enhanced: Number(e.target.value) })}>{options}</select></label>
        <label>排序 <select id="studio-overlay-sort" style={controlStyle} value={sort} onChange={e => {
          const choice = e.target.value;
          if (choice === "base" || choice === "upper" || choice === "gain" || choice === "original") onOptionsChange({ overlaySort: choice });
        }}>
          {Object.entries(sortLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
      </div>}
      {issue ? <p id={sample ? undefined : "studio-overlay-incompatible"} role="status">{issue}</p> : <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, margin: "16px 0 4px", fontSize: 13 }}>
        <span>■ {baseMeasure.label}</span>
        <span><svg width="12" height="12" aria-hidden="true">
          <GainTexture id={hatch} />
          <rect width="12" height="12" fill={tokens.ink} opacity="0.38" />
          <rect width="12" height="12" fill={`url(#${hatch})`} />
        </svg> 差值（{upperMeasure.label} − {baseMeasure.label}）</span>
        {bars.some(({ gain }) => gain < 0) && <span style={{ color: tokens.negative }}>┄ {upperMeasure.label} 下降后的分数</span>}
      </div>
      {bars.length < spec.rows.length && <small>仅展示两列均有分数的模型（{bars.length}/{spec.rows.length}）。</small>}
      {bars.length === 0 ? <MatrixImageNotice>请在所选两列中填写同一模型的分数。</MatrixImageNotice> : (
        <svg role="img" aria-label={`${baseMeasure.label} 与 ${upperMeasure.label} 增益对比`} viewBox={`0 0 ${width} ${height}`} style={{ display: "block", width: "100%" }}>
          <GainTexture id={plotHatch} />
          {ticks.map((value, i) => <g key={i}>
            <line x1={left} x2={width - 12} y1={y(value)} y2={y(value)} stroke={tokens.grid} strokeDasharray={tokens.gridDash} />
            <text x={left - 8} y={y(value)} dy="0.35em" textAnchor="end" fontSize={11} fill={tokens.muted}>{formatValue(value, baseMeasure.format)}</text>
          </g>)}
          <line x1={left} x2={width - 12} y1={baseline} y2={baseline} stroke={tokens.baseline} />
          {bars.map(({ row, index, base, upper, gain }, position) => {
            const x = roundCoord(left + (position + 0.5) * step);
            const color = rowColors[index] ?? modelBrand(row).color;
            const baseY = y(base);
            const upperY = y(upper);
            const changeTop = Math.min(baseY, upperY);
            const changeHeight = roundCoord(Math.abs(baseY - upperY));
            const top = Math.min(baseline, changeTop);
            const name = `${index === protagonistIndex ? "★ " : ""}${row.name}`;
            const delta = `${gain > 0 ? "+" : ""}${formatValue(gain, baseMeasure.format === "percent" ? "number" : baseMeasure.format)}${baseMeasure.format === "percent" ? " 个百分点" : ""}`;

            return <g key={index} transform={`translate(${x} 0)`} textAnchor="middle">
              <title>{name} · {baseMeasure.label} {scoreLabel(base, baseMeasure.format)} · {upperMeasure.label} {scoreLabel(upper, upperMeasure.format)} · Δ {delta}</title>
              <rect data-testid="studio-overlay-base-bar" x={-28} y={Math.min(baseline, baseY)} width={56} height={roundCoord(Math.abs(baseline - baseY))} fill={color} />
              {gain !== 0 && <g data-testid="studio-overlay-change">
                <rect x={-28} y={changeTop} width={56} height={changeHeight} fill={gain < 0 ? tokens.negative : color} opacity={gain < 0 ? 0.85 : 0.38} />
                <rect x={-28} y={changeTop} width={56} height={changeHeight} fill={`url(#${plotHatch})`} />
                {gain < 0 && <line data-testid="studio-overlay-lower-end" x1={-31} x2={31} y1={upperY} y2={upperY} stroke={tokens.negative} strokeWidth={2} strokeDasharray="4 2" />}
              </g>}
              <text y={roundCoord(top - 23)} fill={gain < 0 ? tokens.negative : gain > 0 ? tokens.positive : tokens.muted} fontWeight={700} fontSize={12}>{delta}</text>
              <text y={roundCoord(top - 6)} fill={tokens.ink} fontWeight={700} fontSize={11}>{scoreLabel(base, baseMeasure.format)} → {scoreLabel(upper, upperMeasure.format)}</text>
              <CenteredSvgModelAttribution model={row} x={0} y={272} size={18} />
              {rotated ? <text transform={`translate(3 ${labelY}) rotate(-50)`} textAnchor="end" fontSize={12} fill={tokens.ink}>{name}</text> :
                <foreignObject x={roundCoord(-step / 2 + 3)} y={295} width={roundCoord(step - 6)} height={height - 295}>
                  <div style={{ textAlign: "center", overflowWrap: "anywhere", fontSize: 12, lineHeight: "16px", color: tokens.ink }}>{name}</div>
                </foreignObject>}
            </g>;
          })}
        </svg>
      )}
      </>}
    </section>
  );
}

// Keep each SVG self-contained, including in separate exported fragments.
function GainTexture({ id }: { id: string }) {
  return <defs><pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse">
    <path d="M-1 1l2-2 M0 6l6-6 M5 7l2-2" stroke="#ffffff" strokeOpacity="0.65" />
  </pattern></defs>;
}
