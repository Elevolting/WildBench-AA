"use client";

import { useStylePreview } from "./chart-library/chart-preview";
import { MatrixImageNotice } from "./studio/_matrix/matrix-image-notice";
import { modelBrand } from "./model-brand";
import { useId, type ReactElement } from "react";
import type { MatrixPlotControls } from "../../shared/matrix-presentation";
import { formatValue, type MetricChartSpec, type ValueFormat } from "../../shared/charts/chart-spec";
import { figureSurface } from "./figure-paint";
import type { FigureStyle } from "../../shared/figure-style";
import { CenteredSvgModelAttribution } from "./svg-model-attribution";
import type { MatrixOverlayPair } from "./matrix-store";
import { gainIssue } from "../../shared/charts/matrix-chart-compatibility";
import { nativeQuantity } from "../../shared/charts/native-unit-display";
import { matrixRowLabels } from "./matrix-row-labels";
import { exactDecimalDifference, compareDecimalDifferences } from "../../shared/charts/decimal-difference";

interface OverlayProps extends MatrixPlotControls {
  figureStyle?: FigureStyle;
  spec: MetricChartSpec;
  dark: boolean;
  rowColors: readonly string[];
  protagonistIndex: number | null;
  combinationRoster?: boolean;
  rowLabels?: readonly string[];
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

// A bounded inline slot for short labels. Long/unknown glyph runs are shown in
// full in the wrapped, numbered key instead of overflowing adjacent bars.
function labelWidth(text: string, font: number): number {
  let em = 0;
  for (const c of text) {
    em += c === " " ? .55 : /[0-9.,/+e-]/.test(c) ? .9 : /[a-z]/i.test(c) ? 1.3 : 2;
  }
  return Math.ceil(em * font) + 16;
}

function scoreLabel(value: number, format: ValueFormat): string {
  return format === "percent" ? `${value.toFixed(1)}%` : formatValue(value, format);
}

export function MatrixOverlayGainView({ spec, dark, figureStyle, rowColors, protagonistIndex, pair, onPairChange, combinationRoster = spec.rows.some(row => row.participant), rowLabels, options: settings, onOptionsChange }: OverlayProps) {
  const sample = useStylePreview();
  const sort = settings.overlaySort ?? "upper";
  const hatch = useId();
  const plotHatch = useId();
  const tokens = figureSurface(dark, figureStyle);
  if (spec.measures.length < 2) return <p style={{ color: tokens.ink }}>双层增益柱图需要至少 2 列对比基准（如 Pass@1 与 Cons@N）。</p>;

  const { base: baseIndex, enhanced: upperIndex } = pair;
  const baseMeasure = spec.measures[baseIndex];
  const upperMeasure = spec.measures[upperIndex];
  const issue = gainIssue(spec.measures, pair, combinationRoster);
  const names = combinationRoster ? rowLabels ?? matrixRowLabels(spec.rows) : undefined;
  const plainPercent = combinationRoster && /^(?:%|percent|percentage|百分比|百分数)$/i.test(baseMeasure?.unit?.normalize("NFKC").trim() ?? "");
  const tick = (value: number) => formatValue(value, combinationRoster ? "number" : baseMeasure.format);
  const pairs = issue ? [] : spec.rows.flatMap((row, index) => {
    const base = row.values[baseIndex];
    const upper = row.values[upperIndex];
    if (base == null || upper == null) return [];
    const gain = upper - base, exact = combinationRoster ? exactDecimalDifference(base, upper) : null;
    const baseText = combinationRoster ? nativeQuantity(base,baseMeasure) : scoreLabel(base,baseMeasure.format);
    const upperText = combinationRoster ? nativeQuantity(upper,upperMeasure) : scoreLabel(upper,upperMeasure.format);
    const delta = exact ? `${exact.coefficient > BigInt(0) ? "+" : ""}${exact.text} ${plainPercent ? "个百分点" : baseMeasure.unit}` :
      `${gain > 0 ? "+" : ""}${formatValue(gain, baseMeasure.format === "percent" ? "number" : baseMeasure.format)}${baseMeasure.format === "percent" ? " 个百分点" : ""}`;
    return [{ row, index, base, upper, gain, exact, baseText, upperText, delta }];
  });
  const bars = sort === "original" ? pairs : [...pairs].sort((a, b) =>
    sort === "gain" && a.exact && b.exact ? compareDecimalDifferences(b.exact,a.exact) : b[sort] - a[sort]);
  const min = Math.min(0, ...pairs.map(pair => Math.min(pair.base, pair.upper)));
  const max = Math.max(0, ...pairs.map(pair => Math.max(pair.base, pair.upper)));
  const ceiling = max === min ? 1 : max;
  const y = (value: number) => roundCoord(48 + (ceiling - value) / (ceiling - min) * 218);
  const baseline = y(0);
  const rotated = bars.length > 8;
  const longest = Math.max(0, ...bars.map(({ row, index }) => [...(names?.[index] ?? row.name)].length));
  const ticks = Array.from({ length: 6 }, (_, i) => min + (ceiling - min) * i / 5);
  const left = Math.max(52, ...ticks.map(value => tick(value).length * 8 + 12),
    rotated ? longest * 6 : 0);
  const naturalSlot = rotated ? 98 : 114;
  const needed = combinationRoster ? Math.max(0, ...bars.map(b=>Math.max(labelWidth(b.baseText+" → "+b.upperText,11),labelWidth(b.delta,12)))) : 0;
  const keyBelow = needed > Math.max(rotated ? 144 : 320, (540-left-12)/Math.max(1,bars.length));
  const slot = keyBelow ? naturalSlot : Math.max(naturalSlot,needed);
  const width = Math.max(540, left + slot * bars.length + 12);
  const step = (width - left - 12) / Math.max(1, bars.length);
  const labelY = 305;
  const height = labelY + (rotated ? longest * 9 + 16 : Math.ceil(longest / 10) * 16 + 24);
  const controlStyle = { color: tokens.ink, background: tokens.surface, border: `1px solid ${tokens.border}` };
  const scrollPlot = (plot: ReactElement) => combinationRoster ? <div style={{overflowX:"auto",minWidth:0,maxWidth:"100%"}}>{plot}</div> : plot;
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
      {combinationRoster && <p>作者登记的两列原始值，单位：{baseMeasure.unit}。正差表示该行增强列数值更高，不是单项与组合的实测增益，也不证明成员贡献。</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, margin: "16px 0 4px", fontSize: 13 }}>
        <span>■ {baseMeasure.label}</span>
        <span><svg width="12" height="12" aria-hidden="true">
          <GainTexture id={hatch} />
          <rect width="12" height="12" fill={tokens.ink} opacity="0.38" />
          <rect width="12" height="12" fill={`url(#${hatch})`} />
        </svg> 差值（{upperMeasure.label} − {baseMeasure.label}）</span>
        {bars.some(({ gain }) => gain < 0) && <span style={{ color: tokens.negative }}>┄ {upperMeasure.label} 下降后的分数</span>}
      </div>
      {bars.length < spec.rows.length && <small>{combinationRoster ? "仅展示两列均已参评且有登记值的配置" : "仅展示两列均有分数的模型"}（{bars.length}/{spec.rows.length}）。</small>}
      {bars.length === 0 ? <MatrixImageNotice>{combinationRoster ? "所选两列没有同一参评配置的两项可用登记值。" : "请在所选两列中填写同一模型的分数。"}</MatrixImageNotice> : scrollPlot(
        <svg role="img" aria-label={`${baseMeasure.label} 与 ${upperMeasure.label} ${combinationRoster ? "作者登记值差值对照" : "增益对比"}`} viewBox={`0 0 ${width} ${height}`} style={{ display: "block", width: "100%", ...(combinationRoster ? { minWidth:width } : {}) }}>
          <GainTexture id={plotHatch} />
          {ticks.map((value, i) => <g key={i}>
            <line x1={left} x2={width - 12} y1={y(value)} y2={y(value)} stroke={tokens.grid} strokeDasharray={tokens.gridDash} />
            <text x={left - 8} y={y(value)} dy="0.35em" textAnchor="end" fontSize={11} fill={tokens.muted}>{tick(value)}</text>
          </g>)}
          <line x1={left} x2={width - 12} y1={baseline} y2={baseline} stroke={tokens.baseline} />
          {bars.map(({ row, index, base, upper, gain, baseText, upperText, delta }, position) => {
            const x = roundCoord(left + (position + 0.5) * step);
            const color = rowColors[index] ?? modelBrand(row).color;
            const baseY = y(base);
            const upperY = y(upper);
            const changeTop = Math.min(baseY, upperY);
            const changeHeight = roundCoord(Math.abs(baseY - upperY));
            const top = Math.min(baseline, changeTop);
            const name = `${index === protagonistIndex ? "★ " : ""}${names?.[index] ?? row.name}`;

            return <g key={index} transform={`translate(${x} 0)`} textAnchor="middle">
              {combinationRoster ? <title>{`${name} · ${baseMeasure.label} ${baseText} · ${upperMeasure.label} ${upperText} · 作者登记差值 Δ ${delta}`}</title> :
                <title>{name} · {baseMeasure.label} {baseText} · {upperMeasure.label} {upperText} · Δ {delta}</title>}
              <rect data-testid="studio-overlay-base-bar" x={-28} y={Math.min(baseline, baseY)} width={56} height={roundCoord(Math.abs(baseline - baseY))} fill={color} />
              {gain !== 0 && <g data-testid="studio-overlay-change">
                <rect x={-28} y={changeTop} width={56} height={changeHeight} fill={gain < 0 ? tokens.negative : color} opacity={gain < 0 ? 0.85 : 0.38} />
                <rect x={-28} y={changeTop} width={56} height={changeHeight} fill={`url(#${plotHatch})`} />
                {gain < 0 && <line data-testid="studio-overlay-lower-end" x1={-31} x2={31} y1={upperY} y2={upperY} stroke={tokens.negative} strokeWidth={2} strokeDasharray="4 2" />}
              </g>}
              {keyBelow ? <text y={roundCoord(top-6)} fill={tokens.ink} fontWeight={700} fontSize={12}>#{position+1}</text> : <><text y={roundCoord(top - 23)} fill={gain < 0 ? tokens.negative : gain > 0 ? tokens.positive : tokens.muted} fontWeight={700} fontSize={12}>{delta}</text>
              <text y={roundCoord(top - 6)} fill={tokens.ink} fontWeight={700} fontSize={11}>{baseText} → {upperText}</text></>}
              <CenteredSvgModelAttribution model={row} x={0} y={272} size={18} />
              {rotated ? <text transform={`translate(3 ${labelY}) rotate(-50)`} textAnchor="end" fontSize={12} fill={tokens.ink}>{name}</text> :
                <foreignObject x={roundCoord(-step / 2 + 3)} y={295} width={roundCoord(step - 6)} height={height - 295}>
                  <div style={{ textAlign: "center", overflowWrap: "anywhere", fontSize: 12, lineHeight: "16px", color: tokens.ink }}>{name}</div>
                </foreignObject>}
            </g>;
          })}
        </svg>
      )}
      {keyBelow && <div style={{ minWidth:0, maxWidth:"100%", overflowWrap:"anywhere" }}>
        <p>柱上编号对应以下完整原值与差值（按图中顺序）。</p>
        <ol aria-label="按柱上编号列出的完整登记值与作者差值" style={{paddingInlineStart:"2.2em"}}>
          {bars.map(b=><li key={b.index}><strong>{names?.[b.index] ?? b.row.name}</strong>：
            {b.baseText} → {b.upperText}；作者登记差值 {b.delta}</li>)}
        </ol>
      </div>}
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
