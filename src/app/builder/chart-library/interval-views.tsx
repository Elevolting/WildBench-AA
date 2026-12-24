import { modelBrand } from "../model-brand";
import { insideLabelColor, tint } from "../figure-paint";
import { markContrast } from "./chart-bar-fill";
import { type ReactNode, useState } from "react";

import { figureHeaderUnit } from "../../../shared/figure-frame";
import type { FigureStyle } from "../../../shared/figure-style";
import { markEdge, providerPalette } from "./metric-paint";
import { ChartReadout } from "../chart-tooltip";
import { ModelAttributionMark } from "../model-attribution-mark";
import { chartTheme } from "../chart-theme";
import { ModelAxisTick, modelAxisLayout } from "../model-axis-tick";
import { formatValue, type BoxChartSpec, type ChartMeasure, type IntervalChartSpec } from "../../../shared/charts/chart-spec";
import { boxColumns } from "../../../shared/charts/box-columns";
import { usePlotWidth } from "./use-plot-width";
import styles from "./library.module.css";

function scaleFor(measure: ChartMeasure, rows: { low: number; high: number }[]) {
  const transform = measure.scale === "log" ? Math.log10 : (v: number) => v;
  const inverse = measure.scale === "log" ? (v: number) => 10 ** v : (v: number) => v;
  const low = Math.min(...rows.map((row) => transform(row.low)));
  const high = Math.max(...rows.map((row) => transform(row.high)));
  const padding = (high - low) * 0.075 || Math.max(Math.abs(high) * 0.005, 0.001);
  const targetStep = (high - low + 2 * padding) / 5;
  const power = 10 ** Math.floor(Math.log10(targetStep));
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * power >= targetStep) ?? 10) * power;
  const min = measure.scale === "log" ? low - padding : Math.floor((low - padding) / step) * step;
  const max = measure.scale === "log" ? high + padding : Math.ceil((high + padding) / step) * step;
  const divisions = measure.scale === "log" ? 4 : Math.max(1, Math.round((max - min) / step));
  const position = (value: number) => {
    const ratio = (transform(value) - min) / (max - min);
    return (measure.reversed ? 1 - ratio : ratio) * 100;
  };
  const ticks = Array.from({ length: divisions + 1 }, (_, i) => inverse(min + (max - min) * (measure.reversed ? divisions - i : i) / divisions));
  return { position, ticks, trackStyle: { backgroundSize: `${100 / divisions}% 100%` } };
}

function authoredMeasureTitle(measure: ChartMeasure, registeredUnits: boolean): string {
  const unit = registeredUnits ? figureHeaderUnit(measure.label, measure.unit) : undefined;
  return unit ? `${measure.label}（${unit}）` : measure.label;
}

function ScaleFrame({ children, measure, ticks, registeredUnits, protectedInterval }: {
  children: ReactNode;
  measure: ChartMeasure;
  ticks: number[];
  registeredUnits: boolean;
  protectedInterval: boolean;
}) {
  const axisDetails = registeredUnits || protectedInterval;
  return (
    <>
      {axisDetails && <p className={styles.boxAxisTitle} data-testid="interval-axis-title">
        <span>{authoredMeasureTitle(measure, registeredUnits)}{!measure.unit && "（单位未登记）"}</span>
        <small>{measure.better === "lower" ? "越低越好" : "越高越好"} · {measure.reversed ? "反向轴" : "正向轴"} · {measure.scale === "log" ? "对数尺度" : "线性尺度"}；原名次不随原值编辑重算</small>
        {protectedInterval && <small>色条自坐标轴下界起；细线标区间上下界，圆点标主值。</small>}
      </p>}
      <div className={styles.scrollChart}>
        <div className={styles.intervalTable}>
          <div className={styles.intervalHeader}><span>模型</span><span>{axisDetails ? "原值区间" : authoredMeasureTitle(measure, false) + " 区间"}</span><span>{axisDetails ? "主值" : "分数"}</span><span>{axisDetails ? "原名次范围" : "名次范围"}</span><span>样本量</span></div>
          {children}
          <div className={styles.intervalAxis}><span /><div>{ticks.map((value, idx) => <span key={idx}>{formatValue(value, measure.format)}</span>)}</div></div>
        </div>
      </div>
    </>
  );
}

export function IntervalView({ spec, style, registeredUnits = false, protectedInterval = false }: {
  spec: IntervalChartSpec; style?: FigureStyle; registeredUnits?: boolean; protectedInterval?: boolean;
}) {
  const colors = providerPalette(style, spec.rows);
  const { measure } = spec;
  const { position, ticks, trackStyle } = scaleFor(measure, spec.rows);
  const rows = [...spec.rows].sort((a, b) => (b.value - a.value) * (measure.better === "higher" ? 1 : -1));
  return (
    <ScaleFrame measure={measure} ticks={ticks} registeredUnits={registeredUnits} protectedInterval={protectedInterval}>
      {rows.map((row, i) => {
        const color = colors?.get(row.provider) ?? modelBrand(row).color;
        const value = formatValue(row.value, measure.format);
        const details = `${value} · ${formatValue(row.low, measure.format)} – ${formatValue(row.high, measure.format)}`;
        const origin = measure.reversed ? 100 : 0;
        const estimate = position(row.value);
        const whisker = [row.low, row.high].map(position);
        return (
          <div key={i} className={`${styles.intervalRow} ${styles.eloRow}`} data-testid="interval-row">
            <strong><ModelAttributionMark model={row} size={20} />{row.name}</strong>
            <div className={styles.glyphTrack} role="img" style={trackStyle} tabIndex={0} aria-label={`${row.name} · ${measure.label} · ${details}`}>
              <svg width="100%" height="26" aria-hidden="true">
                <rect x={`${Math.min(origin, estimate)}%`} y={6} width={`${Math.abs(estimate - origin)}%`} height={14} rx={2} fill={color} stroke={markEdge(style, color)} data-testid="elo-score-bar" />
                <line x1={`${whisker[0]}%`} x2={`${whisker[1]}%`} y1={13} y2={13} stroke="var(--surface)" strokeWidth={3.5} />
                <line x1={`${whisker[0]}%`} x2={`${whisker[1]}%`} y1={13} y2={13} stroke="var(--ink)" strokeWidth={1.2} />
                {whisker.map((edge, index) => <g key={index}>
                  <line x1={`${edge}%`} x2={`${edge}%`} y1={9} y2={17} stroke="var(--surface)" strokeWidth={3.5} />
                  <line x1={`${edge}%`} x2={`${edge}%`} y1={9} y2={17} stroke="var(--ink)" strokeWidth={1.2} />
                </g>)}
                <circle cx={`${estimate}%`} cy={13} r={2.6} fill="var(--ink)" stroke="var(--surface)" strokeWidth={1} />
              </svg>
              <span className={styles.statTooltip}>{details}</span>
            </div>
            <div className={styles.intervalValue}>
              <b>{value}</b>
              <span>{row.value - row.low === row.high - row.value
                ? `±${formatValue(row.high - row.value, measure.format)}`
                : `${formatValue(row.low, measure.format)}–${formatValue(row.high, measure.format)}`}</span>
            </div>
            <span className={protectedInterval ? `${styles.intervalMeta} ${styles.protectedIntervalRank}` : styles.intervalMeta}>{row.rankRange}</span>
            <span className={styles.intervalMeta}>{row.samples === null ? "—" : formatValue(row.samples, "number")}</span>
          </div>
        );
      })}
    </ScaleFrame>
  );
}

function boxBoundaryInk(card: string, inside: string): string {
  // Pick the neutral with the strongest minimum contrast against the two
  // adjacent surfaces; the original provider stroke is painted on top.
  const bright = Math.min(markContrast("#ffffff", card), markContrast("#ffffff", inside));
  const dark = Math.min(markContrast("#000000", card), markContrast("#000000", inside));
  return bright >= dark ? "#ffffff" : "#000000";
}

export function BoxView({ spec, style, registeredUnits = false, surface }: {
  spec: BoxChartSpec; style?: FigureStyle; registeredUnits?: boolean; surface?: string;
}) {
  const colors = providerPalette(style, spec.rows);
  // The true surface, not the UI theme or a protected-work marker, controls
  // this rendering-only fallback. An ordinary exported JSON behaves identically.
  const darkSurface = surface && markContrast("#ffffff", surface) > markContrast("#000000", surface) ? surface : undefined;
  const [active, setActive] = useState<number | null>(null);
  const { measure } = spec;
  const columns = boxColumns(spec.whiskerPercentiles);
  const { position, ticks } = scaleFor(measure, spec.rows);
  const rows = [...spec.rows].sort((a, b) => (b.median - a.median) * (measure.better === "higher" ? 1 : -1));
  const labels = modelAxisLayout(rows);
  const left = Math.max(64, labels.left);
  const right = Math.max(20, labels.right);
  // Keep the glyph in view for a one/two-model phone card. Larger
  // experiments retain their scrollable spacing, and desktop widths expand.
  const { ref, width } = usePlotWidth(Math.max(rows.length <= 2 ? 260 : 600, left + right + rows.length * Math.max(80, labels.pitch)));
  const axisTitle = authoredMeasureTitle(measure, registeredUnits);
  const separateTitle = registeredUnits || Array.from(axisTitle).length > 24;
  const axisDirection = measure.better === "lower" ? "越低越好" : "越高越好";
  const gutter = (width - left - right) / rows.length;
  const glyphWidth = Math.min(52, gutter * 0.63);
  const top = 45;
  const bottom = 288;
  const height = Math.max(403, bottom + 7 + labels.height);
  const y = (value: number) => bottom - position(value) / 100 * (bottom - top);
  const current = active === null ? null : rows[active];
  return (
    <>
      <p className={styles.plotKey} data-testid="box-whisker-legend">
        <svg width="32" height="16" viewBox="0 0 32 16" aria-hidden="true">
          <path d="M2 4v8m0-4h28m0-4v8" fill="none" stroke="currentColor" />
          <rect x="8" y="3" width="16" height="10" fill="var(--control)" stroke="currentColor" />
          <path d="M16 3v10" stroke="currentColor" />
        </svg>
        须线 {columns[0].label}–{columns[4].label} · 箱体 P25–P75 · 箱内横线 P50
      </p>
      {separateTitle && <p className={styles.boxAxisTitle} data-testid="box-axis-title">
        <span>{axisTitle}</span>{registeredUnits && <small>{axisDirection} · {measure.reversed ? "反向轴" : "正向轴"}</small>}
      </p>}
      <div className={styles.scrollChart} ref={ref}>
        <div className={styles.rankPlot} style={{ minWidth: width }}>
          <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} data-testid="vertical-box-plot" role="group" aria-label={`${axisTitle} 的纵向分位箱线图`}>
            {!separateTitle && <text x={12} y={22} fill="var(--ink)" fontSize={13}>{axisTitle}</text>}
            {ticks.map((value, index) => (
              <g key={index}>
                <line x1={left} x2={width - right} y1={y(value)} y2={y(value)} stroke="var(--line)" strokeDasharray={chartTheme.gridDash} />
                <text x={left - 8} y={y(value)} textAnchor="end" dominantBaseline="middle" {...chartTheme.tick} fill="var(--muted)">{formatValue(value, measure.format)}</text>
              </g>
            ))}
            {rows.map((row, index) => {
              const x = left + (index + 0.5) * gutter;
              const color = colors?.get(row.provider) ?? modelBrand(row).color;
              const legacyOutline = !darkSurface ? markEdge(style, color) : undefined;
              const boxFill = darkSurface && tint(color, darkSurface, 0.18);
              const whiskerOutline = darkSurface && markContrast(color, darkSurface) < 3
                ? insideLabelColor(darkSurface) : legacyOutline;
              const bodyOutline = darkSurface && boxFill &&
                (markContrast(color, darkSurface) < 3 || markContrast(color, boxFill) < 3)
                ? boxBoundaryInk(darkSurface, boxFill) : undefined;
              const medianOutline = boxFill && markContrast(color, boxFill) < 3 ? insideLabelColor(boxFill) : legacyOutline;
              const stroke = legacyOutline ? "currentColor" : color;
              const boxTop = Math.min(y(row.q1), y(row.q3));
              const boxHeight = Math.max(1, Math.abs(y(row.q1) - y(row.q3)));
              const center = y(row.median);
              return (
                <g key={index} data-testid="box-row" tabIndex={0} aria-label={row.name}
                  opacity={active !== null && active !== index ? 0.34 : 1}
                  onMouseEnter={() => setActive(index)} onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(index)} onBlur={() => setActive(null)}>
                  {whiskerOutline && <g stroke={whiskerOutline} strokeWidth={3} fill="none" aria-hidden="true">
                    <line x1={x} x2={x} y1={y(row.low)} y2={y(row.high)} />
                    {[row.low, row.high].map((edge, i) => <line key={i} x1={x - glyphWidth / 4} x2={x + glyphWidth / 4} y1={y(edge)} y2={y(edge)} />)}
                    {legacyOutline && <rect x={x - glyphWidth / 2} y={boxTop} width={glyphWidth} height={boxHeight} />}
                  </g>}
                  <line x1={x} x2={x} y1={y(row.low)} y2={y(row.high)} stroke={stroke} color={legacyOutline && color} />
                  {[row.low, row.high].map((edge, i) => <line key={i} x1={x - glyphWidth / 4} x2={x + glyphWidth / 4} y1={y(edge)} y2={y(edge)} stroke={stroke} color={legacyOutline && color} />)}
                  <rect x={x - glyphWidth / 2} y={boxTop} width={glyphWidth} height={boxHeight} fill="var(--surface)" />
                  <rect x={x - glyphWidth / 2} y={boxTop} width={glyphWidth} height={boxHeight} fill={stroke} fillOpacity={0.18}
                    stroke={bodyOutline ? "none" : stroke} color={legacyOutline && color} />
                  {bodyOutline && <g fill="none" aria-hidden="true">
                    <rect x={x - glyphWidth / 2} y={boxTop} width={glyphWidth} height={boxHeight} stroke={bodyOutline} strokeWidth={3} />
                    <rect x={x - glyphWidth / 2} y={boxTop} width={glyphWidth} height={boxHeight} stroke={color} />
                  </g>}
                  {medianOutline && <line x1={x - glyphWidth / 2} x2={x + glyphWidth / 2} y1={center} y2={center} stroke={medianOutline} strokeWidth={3.8} />}
                  <line x1={x - glyphWidth / 2} x2={x + glyphWidth / 2} y1={center} y2={center} stroke={stroke} color={legacyOutline && color} strokeWidth={1.8} />
                  <text x={x} y={center} dominantBaseline="middle" textAnchor="middle" fontSize={11.5} fontWeight={650} fill="var(--ink)" stroke="var(--surface)" strokeWidth={3.5} paintOrder="stroke">{formatValue(row.median, measure.format)}</text>
                  <ModelAxisTick x={x} y={bottom + 7} model={row} textContrastSurface={darkSurface} />
                </g>
              );
            })}
          </svg>
          {current && <div className={styles.rankTooltip}><ChartReadout name={current.name} provider={current.provider} note={null} values={columns.map(({ key, label }) => ({ label, value: formatValue(current[key], measure.format) }))} /></div>}
        </div>
      </div>
    </>
  );
}
