"use client";

import { useChartChoice, useStylePreview } from "./chart-library/chart-preview";
import type { MatrixPlotControls } from "../../shared/matrix-presentation";
import { MatrixImageNotice } from "./studio/_matrix/matrix-image-notice";
import { modelBrand } from "./model-brand";
import { paints, type FigureStyle } from "../../shared/figure-style";
import { figureSurface, stackSegmentPaint } from "./figure-paint";
import { controlStyle, modelOrder, nativeValue, numericUnit, type ComparisonProps, type MatrixViewProps } from "./studio/_matrix/matrix-comparison";

import { Fragment, useId, useState } from "react";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, Rectangle, ResponsiveContainer, Tooltip } from "recharts";
import { ModelAttributionMark, visibleBasePublishers } from "./model-attribution-mark";
import { CenteredSvgModelAttribution, svgAttributionWidth } from "./svg-model-attribution";
import { nativeAxisCaption } from "../../shared/figure-frame";
import { nativeQuantity } from "../../shared/charts/native-unit-display";
import { formatExactValue, formatValue, type ChartMeasure } from "../../shared/charts/chart-spec";
import { modelSeriesStyle } from "./chart-library/series-identity";
import type { AxisTickPosition } from "./model-axis-tick";
import { radarLabels } from "./chart-library/radar-labels";
import { RadarLabelKey } from "./chart-library/metric-views";
import { radarOutline, SeriesLegend } from "./chart-library/series-legend";
import type { MatrixParticipation } from "./matrix-store";
import { rankMatrixColumns } from "./matrix-rank-distribution";
import { normalizeColumn } from "./weighted-ranking";

const tooltipStyle = (tokens: ReturnType<typeof figureSurface>) => ({
  background: tokens.surface,
  color: tokens.ink,
  borderColor: tokens.border,
  borderRadius: 8,
  fontSize: 12,
  fontVariantNumeric: "tabular-nums",
  boxShadow: "0 6px 20px rgba(0,0,0,0.08)",
});

function stackLabel(value: number, measure: ChartMeasure): string {
  return /\(k\)/i.test(measure.label) ? `${Math.round(value)}k` : formatValue(value, measure.format);
}

export function MatrixAaRawStackView({ spec, dark, figureStyle, rowColors, options, onOptionsChange, markPaint }: MatrixViewProps & MatrixPlotControls & {
  rowColors: readonly string[];
  markPaint?: { style: FigureStyle; base: string; active: readonly boolean[] };
}) {
  const sample = useStylePreview();
  const tokens = figureSurface(dark, figureStyle);
  const patternId = useId();
  const order = options.rawStackOrder ?? (spec.measures[0]?.better === "lower" ? "asc" : "desc");
  const first = spec.measures[0];
  if (!first) return <p>请先添加指标。</p>;
  if (first.format === "date" || spec.measures.some(measure => measure.format !== first.format)
    || spec.rows.some(row => row.values.some(value => value !== null && value < 0))) {
    return <p>原始堆叠需要单位相同的非负数值。</p>;
  }

  const rows = spec.rows.map((row, index) => {
    let total = 0;
    const segments = row.values.map((value, col) => {
      total += value ?? 0;
      return { value, col, end: total };
    });
    return { row, index, segments, total, complete: row.values.every(value => value !== null) };
  });
  if (order !== "original") rows.sort((a, b) => Number(b.complete) - Number(a.complete)
    || (order === "asc" ? a.total - b.total : b.total - a.total));

  const maximum = Math.max(1, ...rows.map(item => item.total));
  const plotHeight = 250;
  const baseline = plotHeight + 25;
  const totalFontSize = 11;
  const segmentFontSize = 10;
  const totals = rows.map(({ total, complete }) => complete ? stackLabel(total, first) : "—");
  // Numeric labels use tabular figures; reserve up to one em per character.
  const totalLabelWidth = Math.max(...totals.map(label => label.length * totalFontSize), 0);
  const segmentLabelWidth = Math.max(0, ...rows.flatMap(({ segments }) => segments.flatMap(({ col, value }) =>
    value !== null && value / maximum * plotHeight >= 18 ? [stackLabel(value, spec.measures[col]).length * segmentFontSize] : [])));
  const barWidth = Math.max(27, segmentLabelWidth + 8);
  const slot = Math.max(36, totalLabelWidth + 8, barWidth + 10, ...spec.rows.map(row => svgAttributionWidth(visibleBasePublishers(row).length, 18) + 4));
  const leftOffset = Math.max(82, slot / 2 + 12);
  const width = Math.max(360, leftOffset + (rows.length - 1) * slot + slot / 2 + 12);
  const height = baseline + 175;
  const hasPrivate = rows.some(({ row }) => row.publicApi === false);
  return <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}>
    {!sample && <div data-export-exclude="true" style={{ textAlign: "right" }}>
      <select id="studio-matrix-raw-stack-sort" style={controlStyle(tokens)} aria-label="堆叠柱排序" value={order}
        onChange={event => {
          const rawStackOrder = event.target.value;
          if (rawStackOrder === "asc" || rawStackOrder === "desc" || rawStackOrder === "original") onOptionsChange({ rawStackOrder });
        }}>
        <option value="asc">升序 · 越低越好</option><option value="desc">降序 · 越高越好</option><option value="original">原顺序</option>
      </select>
    </div>}
    <div style={{ fontSize: 12, marginBlock: 8 }}>
      {hasPrivate && <div style={{ marginBottom: 6 }}><span style={{ display: "inline-block", width: 12, height: 12,
        background: `repeating-linear-gradient(135deg, ${tokens.muted} 0 1px, ${tokens.subtleSurface} 1px 4px)` }} /> No publicly available API</div>}
      {spec.measures.map((measure, col) => <span key={col} style={{ marginRight: 12 }}>
        <span style={{ opacity: col === 0 ? 1 : col === 1 ? 0.72 : 0.52 }}>●</span> {measure.label}
      </span>)}
    </div>
    <div style={{ overflowX: "auto" }}>
      <svg role="img" aria-label={`AA 原始堆叠柱图 · ${spec.title}`} data-raw-stack-chart viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", minWidth: width, display: "block" }}>
        <defs><pattern id={patternId} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="#fff" strokeOpacity=".62" strokeWidth="2" />
        </pattern></defs>
        {[0, 1, 2, 3, 4].map(tick => <line key={tick} x1={leftOffset - 22} x2={width - 14}
          y1={baseline - tick * plotHeight / 4} y2={baseline - tick * plotHeight / 4} stroke={tokens.grid} strokeDasharray={tokens.gridDash} />)}
        {rows.map(({ row, index, segments, total }, position) => {
          const x = leftOffset + position * slot;
          const top = baseline - total / maximum * plotHeight;
          return <g key={index} transform={`translate(${x},0)`} data-stack-model={row.name}>
            <title>{row.name} · {segments.map(({ value, col }) =>
              `${spec.measures[col].label}: ${value === null ? "—" : stackLabel(value, spec.measures[col])}`).join(" / ")}</title>
            <text y={top - 5} fill={tokens.ink} textAnchor="middle" fontSize={totalFontSize}>{totals[position]}</text>
            {segments.map(({ col, value, end }) => {
              if (value === null) return null;
              const y = baseline - end / maximum * plotHeight;
              const h = value / maximum * plotHeight;
              const radius = end === total ? tokens.barRadius : 0;
              const opacity = col === 0 ? 1 : col === 1 ? 0.72 : 0.52;
              const paint = markPaint?.active[index]
                ? stackSegmentPaint(markPaint.style, rowColors[index], markPaint.base, opacity, h) : undefined;
              return <g key={col}>
                <Rectangle radius={[radius, radius, 0, 0]} x={-barWidth / 2} y={y} width={barWidth} height={h}
                  fill={paint ? "currentColor" : rowColors[index]} color={paint && rowColors[index]} opacity={opacity} />
                {paint?.edge && <rect data-stack-edge="" x={-barWidth / 2 + 0.5} y={y + 0.5} width={barWidth - 1}
                  height={h - 1} rx={Math.min(radius, (h - 1) / 2)} fill="none" stroke="currentColor" color={paint.edge}
                  pointerEvents="none" />}
                {row.publicApi === false && <Rectangle radius={[radius, radius, 0, 0]} x={-barWidth / 2} y={y} width={barWidth} height={h} fill={`url(#${patternId})`} />}
                {h >= 18 && <text y={y + h / 2} dominantBaseline="central" textAnchor="middle" fontSize={segmentFontSize}
                  fill={paint?.label ?? "#ffffff"} data-figure-in-mark={paint ? "" : undefined}
                  stroke={paint && row.publicApi === false ? paint.background : undefined} strokeWidth={paint && row.publicApi === false ? 2 : undefined}
                  paintOrder={paint && row.publicApi === false ? "stroke" : undefined}>{stackLabel(value, spec.measures[col])}</text>}
              </g>;
            })}
            <CenteredSvgModelAttribution model={row} x={0} y={baseline + 6} size={18} />
            <text transform={`translate(2,${baseline + 32}) rotate(-65)`} textAnchor="end" fontSize={11.5} fill={tokens.muted}>{row.name}</text>
          </g>;
        })}
      </svg>
    </div>
  </div>;
}

const radarHeight = 360;
const radarMargin = { top: 20, right: 56, bottom: 20, left: 56 };
const radarRadiusPercent = 68;
const radarLabelSize = 11.5;

function radarMinimumWidth(measures: readonly ChartMeasure[]) {
  const radius = (radarHeight - radarMargin.top - radarMargin.bottom) / 2 * radarRadiusPercent / 100;
  return Math.ceil(Math.max(0, ...measures.map(({ label }, index) => {
    const offset = Math.abs(Math.sin(index * 2 * Math.PI / measures.length));
    const width = Array.from(label).reduce((sum, char) => {
      if (/[\s.,ijlI1'|]/.test(char)) return sum + 4;
      if (/[MWmw@%]/.test(char)) return sum + 11;
      return sum + (/^[\x20-\x7e]$/.test(char) ? 8 : radarLabelSize + 1);
    }, 0);
    // Top and bottom ticks are centered. Side ticks extend away from the polygon.
    return offset < 1e-6 ? width + 16 : 2 * (width + radius * offset + 12);
  })));
}

export function MatrixRadarView({ spec, dark, figureStyle, rowColors, rowLabels, selected, edges, hiddenSelectionCount, onToggleRow }: MatrixViewProps & {
  rowLabels: readonly string[];
  selected: readonly number[];
  edges?: readonly (string | undefined)[];
  hiddenSelectionCount: number;
  onToggleRow: (index: number) => void;
}) {
  const sample = useStylePreview();
  const tokens = figureSurface(dark, figureStyle);
  const [highlight, setHighlight] = useChartChoice("modelHighlight", null);
  const columns = spec.measures.map((measure, index) => normalizeColumn(spec.rows, index, measure.better));
  const data = spec.measures.map((measure, col) => ({ axis: measure.label, ...Object.fromEntries(spec.rows.map((_, row) => [`model${row}`, columns[col][row] === null ? null : columns[col][row] * 100])) }));
  const colors = (rowColors ?? spec.rows.map(row => modelBrand(row).color)).map(color => color.toLowerCase());
  const series = selected.map(index => {
    const label = rowLabels[index];
    const color = colors[index];
    const siblings = rowLabels.filter((_, i) => colors[i] === color);
    return { index, label, color, edge: edges?.[index], modelName: spec.rows[index].name, provider: spec.rows[index].provider, ...modelSeriesStyle(label, siblings) };
  });
  const nativeWidth = radarMinimumWidth(spec.measures);
  const margin = radarMargin.left + radarMargin.right;
  const diameter = Math.min(nativeWidth - margin, radarHeight - radarMargin.top - radarMargin.bottom);
  const plan = radarLabels(spec.measures, diameter * radarRadiusPercent / 200);
  const foreground = Boolean(plan) || paints(figureStyle, "fontSize") || series.some(item => item.edge);
  // Keep the numbers between adjacent axes and the zero off the real origin
  // marker. Rotating them with the spoke made 100 overlap a five-axis name.
  const angle = foreground ? 90 - Math.min(36, 180 / spec.measures.length) : 36;
  const scale = <PolarRadiusAxis angle={angle} tickCount={5} axisLine={false} domain={[0, 100]} tickLine={false}
    tick={foreground ? ({ x = 0, y = 0, payload }: AxisTickPosition & { payload: { value: number } }) =>
      <text x={x - (payload.value === 0 ? 10 : 0)} y={y} fill={tokens.muted} fontSize={11.5}
        textAnchor="middle" dominantBaseline="central" stroke={tokens.surface} strokeWidth={3}
        paintOrder="stroke" pointerEvents="none">{payload.value}</text>
      : { fill: tokens.muted, fontSize: 11.5 }} />;
  const focused = series.some(item => item.label === highlight) ? highlight : null;
  const flatColumns = spec.measures.flatMap((measure, col) => {
    const values = spec.rows.flatMap(row => row.values[col] == null ? [] : [row.values[col]]);
    return values.length && values.every(value => value === values[0]) ? [{ col, measure, raw: values[0], count: values.length }] : [];
  });

  return <div data-testid={sample ? undefined : "studio-matrix-radar"} style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}>
    {!sample && <div data-export-exclude="true" style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>{spec.rows.map((row, index) => <button key={`${row.provider}-${row.name}-${index}`} type="button" id={`studio-radar-model-${index}`} aria-pressed={selected.includes(index)} disabled={selected.length === 1 && selected.includes(index)} onClick={() => onToggleRow(index)} style={{ ...controlStyle(tokens), boxShadow: selected.includes(index) ? `inset 0 -2px ${colors[index]}` : undefined, padding: "3px 9px", lineHeight: 1.35, cursor: "pointer" }}>{rowLabels[index]}</button>)}</div>}
    {!sample && hiddenSelectionCount > 0 && <p id="studio-matrix-radar-hidden-selection" role="status" data-export-exclude="true">
      已选模型中有 {hiddenSelectionCount} 个隐藏，重新显示后会恢复绘制。
    </p>}
    {selected.length === 0 ? <MatrixImageNotice>选择至少一个可见模型查看雷达图。</MatrixImageNotice> : <>
      <div style={{ overflowX: "auto" }}>
        <ResponsiveContainer width="100%" minWidth={plan ? Math.max(plan.minWidth, plan.radius * 2 + margin) : nativeWidth}
          height={plan?.height ?? radarHeight}>
          <RadarChart data={data} margin={radarMargin} outerRadius={plan?.radius ?? `${radarRadiusPercent}%`}>
            <PolarGrid stroke={tokens.grid} strokeDasharray={tokens.gridDash} />
            <PolarAngleAxis dataKey="axis" axisLine={false} tickLine={false} tickSize={plan?.tickSize ?? 8}
              tick={plan ? ({ index = 0, x = 0, y = 0 }: AxisTickPosition) => {
                const tick = plan.ticks[index];
                return <text x={x + tick.dx} y={y + tick.dy} fill={tokens.muted} fontSize={plan.size}
                  textAnchor="middle" dominantBaseline="central" aria-label={spec.measures[index].label}
                  data-radar-label={index}>{index + 1}</text>;
              } : { fill: tokens.muted, fontSize: radarLabelSize }} />
            {!foreground && scale}
            <Tooltip contentStyle={tooltipStyle(tokens)} />
            {series.map(({ index, label, color, dash, symbol, edge }) => {
              const emphasized = focused === null || focused === label;
              return <Radar isAnimationActive={false} key={index} name={label} dataKey={`model${index}`}
                shape={radarOutline({ color, edge })} stroke={color} fill={color} fillOpacity={emphasized ? 0.1 : 0.015} strokeOpacity={emphasized ? 1 : 0.18} strokeWidth={2}
                strokeDasharray={dash === "solid" ? undefined : dash} activeDot={false} connectNulls={false}
                dot={({ cx, cy, index: col }: { cx?: number; cy?: number; index?: number }) => {
                  if (cx === undefined || cy === undefined || col === undefined || columns[col][index] === null) return <g key={col} />;
                  const props = { fill: edge ? "currentColor" : color, color: edge && color, stroke: edge ?? tokens.surface, opacity: emphasized ? 1 : 0.18 };
                  if (symbol === "square") return <rect key={col} {...props} x={cx - 3} y={cy - 3} width={6} height={6} />;
                  if (symbol === "diamond") return <path key={col} {...props} d={`M${cx} ${cy - 5} l5 5 -5 5 -5 -5 Z`} />;
                  return <circle key={col} {...props} cx={cx} cy={cy} r={3.5} />;
                }} />;
            })}
            {foreground && scale}
          </RadarChart>
        </ResponsiveContainer>
      </div>
      {plan && <RadarLabelKey measures={spec.measures} />}
      <SeriesLegend sample={sample} items={series} selected={focused} onSelect={setHighlight} />
    </>}
    <small style={{ color: tokens.muted }}>以 {spec.rows.length} 个可见模型为参照，按列归一化至 0–100。数值越高表示该列相对表现越好。</small>
    {flatColumns.length > 0 && <div data-testid="studio-radar-flat-columns" style={{ color: tokens.muted, fontSize: 12, marginTop: 6 }}>
      <p style={{ margin: 0 }}>等值列或单样本列按规则显示为 100，该列无可区分的相对差异。</p>
      <ul style={{ display: "flex", flexWrap: "wrap", columnGap: 18, rowGap: 4, marginBlock: 4, paddingInlineStart: 18 }}>
        {flatColumns.map(({ col, measure, raw, count }) => <li key={col} data-testid={`studio-radar-flat-${col}`}>
          {measure.label} · 原值 {nativeValue(raw, measure)} · 有值 {count} / {spec.rows.length} 项
        </li>)}
      </ul>
    </div>}
  </div>;
}

export function MatrixSlopeRankView({ spec, dark, figureStyle, rowColors, rowLabels, participation, outlines }: MatrixViewProps & {
  outlines?: readonly (string | undefined)[];
  rowLabels: readonly string[];
  participation: MatrixParticipation;
}) {
  const tokens = figureSurface(dark, figureStyle);
  const [focus, setFocus] = useState<number | null>(null);
  const columns = rankMatrixColumns(spec, participation);
  if (!columns.length) return <MatrixImageNotice>添加评测分数列后可查看排名变化。</MatrixImageNotice>;
  if (!columns.some(column => column.measured > 0)) return <MatrixImageNotice>当前可见参评对象没有已测分数，无法绘制排名变化。</MatrixImageNotice>;
  const labelWidth = 240;
  const width = labelWidth * 2 + Math.max(240, (columns.length - 1) * 132);
  const height = Math.max(180, 100 + spec.rows.length * 35);
  const x = (col: number) => columns.length === 1 ? width / 2 : labelWidth + (width - labelWidth * 2) * col / (columns.length - 1);
  const y = (rank: number) => 55 + (rank - 1) * 35;
  const color = (index: number) => rowColors?.[index] ?? modelBrand(spec.rows[index]).color;
  const opacity = (index: number) => focus === null || !spec.rows[focus] || focus === index ? 1 : 0.22;
  const edges = columns.length === 1 ? [0] : [0, columns.length - 1];
  function connector(index: number, x1: number, y1: number, x2: number, y2: number, width: number) {
    const outline = outlines?.[index];
    return <>
      {outline && <line data-slope-edge="" x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor"
        color={outline} strokeWidth={width + 1.6} pointerEvents="none" />}
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={outline ? "currentColor" : color(index)}
        color={outline && color(index)} strokeWidth={width} />
    </>;
  }
  const rankGroups = columns.map(({ results }) => {
    const groups = new Map<number, number[]>();
    results.forEach((result, index) => {
      if (result.status !== "ranked") return;
      const peers = groups.get(result.rank);
      if (peers) peers.push(index);
      else groups.set(result.rank, [index]);
    });
    return groups;
  });

  return <div style={{ overflowX: "auto", color: tokens.ink, fontVariantNumeric: "tabular-nums" }}>
    <svg viewBox={`0 0 ${width} ${height}`} style={{ display: "block", width: "100%", minWidth: width }} role="img" aria-label="各基准模型排名变化">
      {columns.map(({ measure, column }, col) => <g key={column}>
        <line x1={x(col)} x2={x(col)} y1={42} y2={height - 20} stroke={tokens.grid} strokeDasharray={tokens.gridDash} />
        <text x={x(col)} y={22} textAnchor="middle" fill={tokens.muted} fontSize={11.5}>{measure.label}</text>
      </g>)}
      {spec.rows.map((_, index) => <g key={index} data-slope-row={index} opacity={opacity(index)}
        onMouseEnter={() => setFocus(index)} onMouseLeave={() => setFocus(null)}>
        {columns.slice(1).map(({ results, column }, i) => {
          const before = columns[i].results[index];
          const after = results[index];
          return before.status === "ranked" && after.status === "ranked" && <Fragment key={column}>
            {connector(index, x(i), y(before.rank), x(i + 1), y(after.rank), 2)}
          </Fragment>;
        })}
      </g>)}
      {rankGroups.map((groups, col) => [...groups].map(([rank, peers]) => <g key={`${col}-${rank}`}
        data-slope-column={columns[col].column} data-slope-rank={rank} data-slope-peer-count={peers.length}>
        <title>{peers.map(index => rowLabels[index]).join("、")}</title>
        {peers.length === 1 && outlines?.[peers[0]] && <circle data-slope-edge="" cx={x(col)} cy={y(rank)} r={12}
          fill={tokens.surface} stroke="currentColor" color={outlines[peers[0]]} strokeWidth={3.6} pointerEvents="none" />}
        <circle cx={x(col)} cy={y(rank)} r={12} fill={peers.length === 1 && outlines?.[peers[0]] ? "none" : tokens.surface}
          stroke={peers.length === 1 ? color(peers[0]) : tokens.ink} strokeWidth={2} />
        <text x={x(col)} y={y(rank) + 4} textAnchor="middle" fill={tokens.ink} fontSize={10}>#{rank}</text>
        {peers.length > 1 && <text x={x(col) + 15} y={y(rank) - 12} fill={tokens.inkSecondary} fontSize={10}>并列 {peers.length}</text>}
      </g>))}
      {edges.map(col => {
        const left = col === 0;
        const edge = left ? x(col) - 36 : x(col) + 36;
        const ordered = [...rankGroups[col]].sort(([a], [b]) => a - b);
        return ordered.flatMap(([rank, peers]) => peers.map((index, position) => {
          const labelY = y(rank) + position * 35;
          return <g key={`${col}-${index}`} opacity={opacity(index)} onMouseEnter={() => setFocus(index)} onMouseLeave={() => setFocus(null)}>
            <title>{rowLabels[index]}</title>
            {connector(index, x(col) + (left ? -12 : 12), y(rank), edge, labelY, 1.5)}
            <foreignObject x={left ? edge - labelWidth + 36 : edge + 4} y={labelY - 13} width={labelWidth - 42} height={26}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: left ? "flex-end" : "flex-start",
                gap: 5, color: tokens.ink, fontSize: 11, lineHeight: "13px", overflowWrap: "anywhere", height: "100%" }}>
                <ModelAttributionMark model={spec.rows[index]} size={18} />{rowLabels[index]}
              </div>
            </foreignObject>
          </g>;
        }));
      })}
    </svg>
    <small style={{ color: tokens.muted }}>按可见参评模型的有效分数排名，同分并列并跳过后续名次。</small>
  </div>;
}

export function MatrixDeltaBaselineView({ spec, dark, figureStyle, rowColors, baselineIndex, rowLabels }: MatrixViewProps & {
  baselineIndex: number;
  rowLabels: readonly string[];
}) {
  const tokens = figureSurface(dark, figureStyle);
  const baseline = spec.rows[baselineIndex];
  const deltas = spec.rows.map(row => spec.measures.map((measure, col) => { const a = row.values[col]; const b = baseline.values[col]; return a == null || b == null ? null : (a - b) * (measure.better === "higher" ? 1 : -1); }));
  const comparable = deltas.some((values, row) => row !== baselineIndex && values.some(value => value !== null));
  const maxima = spec.measures.map((_, col) => Math.max(0, ...deltas.map(row => Math.abs(row[col] ?? 0))));
  return <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}>
    {!comparable && <MatrixImageNotice>没有与当前对照模型共同测量的其他模型。</MatrixImageNotice>}
    <p>对照模型：<strong>{rowLabels[baselineIndex]}</strong> · 正值表示更优</p><div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", width: "100%", minWidth: 600, textAlign: "left", fontVariantNumeric: "tabular-nums" }}><thead><tr><th>模型</th>{spec.measures.map((measure, col) => <th key={`${measure.label}-${col}`} style={{ padding: 10 }}>{measure.label}</th>)}<th>胜出项数 (Win / Tie / Loss)</th></tr></thead><tbody>{spec.rows.map((row, index) => { if (index === baselineIndex) return null; const values = deltas[index]; const win = values.filter(value => value !== null && value > 0).length; const tie = values.filter(value => value === 0).length; const loss = values.filter(value => value !== null && value < 0).length; return <tr key={`${row.provider}-${row.name}-${index}`} style={{ borderTop: `1px solid ${tokens.border}` }}><th style={{ padding: 10, borderInlineStart: `4px solid ${rowColors?.[index] ?? modelBrand(row).color}` }}><span style={{ display: "flex", gap: 6, alignItems: "center" }}><ModelAttributionMark model={row} size={20} />{rowLabels[index]}</span></th>{values.map((value, col) => { const color = value === null || value === 0 ? (tokens.inkSecondary) : value > 0 ? (tokens.positive) : (tokens.negative); return <td key={col} style={{ padding: 10, minWidth: 125 }}><span style={{ color, fontWeight: 700, borderRadius: 999, background: value === null || value === 0 ? "transparent" : value > 0 ? tokens.positiveBg : tokens.negativeBg, padding: "3px 6px" }} title={value === null ? "缺少数据" : value.toString()}>{value === null ? "—" : `${value > 0 ? "+" : ""}${formatValue(value, spec.measures[col].format === "date" ? "number" : spec.measures[col].format)}`}</span><div style={{ position: "relative", height: 6, marginTop: 7, background: tokens.subtleSurface }}><span style={{ position: "absolute", left: "50%", height: "100%", borderLeft: `1px solid ${tokens.baseline}` }} />{value !== null && maxima[col] > 0 && <span style={{ position: "absolute", left: value < 0 ? `${50 - Math.abs(value) / maxima[col] * 50}%` : "50%", width: `${Math.abs(value) / maxima[col] * 50}%`, height: "100%", background: color, borderRadius: value < 0 ? `${tokens.barRadius}px 0 0 ${tokens.barRadius}px` : `0 ${tokens.barRadius}px ${tokens.barRadius}px 0` }} />}</div></td>; })}<td style={{ padding: 10 }}>{win} / {tie} / {loss}</td></tr>; })}</tbody></table></div></div>;
}

function ModelLegend({ spec, rowColors, protagonistIndex, comparisonIndex, order, dark, figureStyle, numbered, rowLabels }: ComparisonProps & { order: readonly number[]; numbered?: boolean; rowLabels?: readonly string[] }) {
  const tokens = figureSurface(dark, figureStyle);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 12, marginTop: 4, borderBottom: `1px solid ${tokens.border}` }}>
      {order.map(index => {
        const role = index === protagonistIndex ? "★ 主角" : index === comparisonIndex ? "对照" : null;
        return (
          <span key={index} data-legend-row={index} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12 }}>
            {numbered && <small style={{ color: tokens.muted }}>#{index + 1}</small>}
            <i style={{ width: 9, height: 9, borderRadius: "50%", background: rowColors[index] }} />
            <ModelAttributionMark model={spec.rows[index]} size={16} />
            {rowLabels?.[index] ?? spec.rows[index].name}
            {role && <strong style={{ border: `1px solid ${tokens.border}`, borderRadius: 10, padding: "1px 6px", fontSize: 10 }}>{role}</strong>}
          </span>
        );
      })}
    </div>
  );
}

export function MatrixBenchmarkGroupedView(props: ComparisonProps & MatrixPlotControls & { rowLabels?: readonly string[]; participation?: MatrixParticipation; combinationRoster?: boolean }) {
  const sample = useStylePreview();
  const { spec, dark, figureStyle, rowColors, protagonistIndex } = props;
  const tokens = figureSurface(dark, figureStyle);
  const displayName = (index:number) => props.rowLabels?.[index] ?? spec.rows[index].name;
  const order = modelOrder(spec, protagonistIndex);
  const typed=props.combinationRoster ?? spec.rows.some(row=>row.participant);
  const rawLabel=(value:number,measure:ChartMeasure)=>typed
    ? measure.unit ? nativeQuantity(value,measure) : formatExactValue(value,measure.format==="usd"||measure.format==="percent"?"number":measure.format)
    : nativeValue(value,measure);
  const clusterLabel=(measure:ChartMeasure)=>typed ? (measure.unit ? nativeAxisCaption(measure) : `${measure.label}（未登记单位）`) : measure.label;
  const sameFormat = spec.measures.every(measure =>
    measure.format === spec.measures[0].format && (typed ? (spec.measures.length===1 || Boolean(measure.unit) && measure.unit===spec.measures[0].unit) : numericUnit(measure) === numericUnit(spec.measures[0])));
  const mixedScale = props.options.benchmarkScale ?? "normalized";
  const normalized = !sameFormat && mixedScale === "normalized";
  const sort = props.options.benchmarkSort ?? "model";
  const clusters = spec.measures.map((measure, col) => {
    // A preserved raw cell outside this column's explicit enrollment is not a
    // measurement shown by the chart, and cannot affect the normalized range.
    const entered=props.participation?.[col];
    const scoped=entered===undefined?spec.rows:spec.rows.map((row,index)=>entered.includes(index)?row:{...row,values:row.values.map((value,j)=>j===col?null:value)});
    const scores = normalized ? normalizeColumn(scoped, col, measure.better) : null;
    const bars = order.flatMap(index => {
      const row = scoped[index];
      const raw = row.values[col];
      const score = scores ? scores[index] : raw;
      if (raw == null || score == null) return [];
      const value = normalized ? score * 100 : raw;
      const label = normalized ? formatValue(value, "number") : rawLabel(raw, measure);
      return [{ row, index, raw, value, label }];
    });
    if (sort === "desc") bars.sort((a, b) => b.value - a.value);
    return { measure, bars };
  });

  const barW = 28;
  const slot = Math.max(36, ...spec.rows.map(row => svgAttributionWidth(visibleBasePublishers(row).length, 16) + 4));
  const clusterGap = 32;
  const round = (n: number) => Math.round(n * 100) / 100;
  const bars = clusters.flatMap(cluster => cluster.bars);
  const values = bars.map(bar => bar.value);
  const min = normalized ? 0 : Math.min(0, ...values);
  const max = normalized ? 100 : Math.max(0, ...values);
  const domainMax = max === min ? min + 1 : max;
  const labelLength = Math.max(0, ...bars.map(bar => bar.label.length));
  const longValues = labelLength > 6;
  const plotTop = longValues ? 42 + labelLength * 6 : 54;
  const baseline = plotTop + 232;
  const y = (value: number) => round(baseline - (value - min) / (domainMax - min) * (baseline - plotTop));
  const zero = y(0);
  const ticks = [0, 1, 2, 3, 4].map(i => {
    const value = min + (domainMax - min) * i / 4;
    const label = formatValue(value, sameFormat && !typed ? spec.measures[0]?.format ?? "number" : "number");
    return { y: y(value), label };
  });
  const nameWidth = Math.max(0, ...bars.map(({ index }) => Array.from(displayName(index)).reduce(
    (width, char) => width + (char.charCodeAt(0) > 127 ? 10 : 7), 0)));
  const left = Math.max(48, Math.ceil(nameWidth * 0.62), ...ticks.map(tick => tick.label.length * 7 + 14));
  const height = baseline + 40 + Math.ceil(nameWidth * 0.79);
  const clusterWidth = Math.max(slot, ...clusters.map(({ bars, measure }) =>
    Math.max(bars.length * slot, clusterLabel(measure).length * 12 + 20)));
  const width = left + clusters.length * (clusterWidth + clusterGap) + 16;

  return (
    <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}>
      {!sample && <div data-export-exclude="true" style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        {!sameFormat && <label>纵轴刻度 <select id="studio-matrix-benchmark-scale" style={controlStyle(tokens)} value={mixedScale}
          onChange={event => props.onOptionsChange({ benchmarkScale: event.target.value === "raw" ? "raw" : "normalized" })}>
          <option value="raw">原始分值</option><option value="normalized">归一化 0–100</option>
        </select></label>}
        <label>簇内排序：<select id="studio-matrix-benchmark-sort" style={controlStyle(tokens)} value={sort}
          onChange={event => props.onOptionsChange({ benchmarkSort: event.target.value === "desc" ? "desc" : "model" })}>
          <option value="model">保持模型顺序</option><option value="desc">按该基准降序</option>
        </select></label>
      </div>}
      <ModelLegend {...props} order={order} />
      <p style={{ fontSize: 12 }}>{normalized ? "各基准按优劣方向归一化至 0–100，越高越好" : "原始分值 · 按各基准原单位标注"}</p>
      <div style={{ overflowX: "auto", scrollbarWidth: "thin" }}>
        <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: "block", minWidth: width }}
          role="img" aria-label={`按基准并列 · ${spec.title}`}>
          {ticks.map((tick, i) => <g key={i}>
            <line x1={left} x2={width - 16} y1={tick.y} y2={tick.y} stroke={tokens.grid} strokeDasharray={tokens.gridDash} />
            <text x={left - 8} y={round(tick.y + 4)} textAnchor="end" fontSize={11} fill={tokens.muted}>{tick.label}</text>
          </g>)}
          <line x1={left} x2={width - 16} y1={zero} y2={zero} stroke={tokens.baseline} />
          {clusters.map(({ measure, bars }, col) => {
            const center = left + col * (clusterWidth + clusterGap) + clusterWidth / 2;
            const pillWidth = clusterLabel(measure).length * 12 + 20;
            const divider = (clusterWidth + clusterGap) / 2;
            return <g key={col} transform={`translate(${center},0)`}>
              {col < clusters.length - 1 && <line x1={divider} x2={divider} y1={4} y2={baseline}
                stroke={tokens.border} strokeDasharray={tokens.gridDash} />}
              <rect x={-pillWidth / 2} y={3} width={pillWidth} height={24} rx={12} fill={tokens.subtleSurface} stroke={tokens.border} />
              <text y={19} textAnchor="middle" fill={tokens.ink} fontWeight={700} fontSize={12}>{clusterLabel(measure)}</text>
              {bars.map(({ row, index, raw, value, label }, position) => {
                const top = Math.min(zero, y(value));
                const labelY = round(top - 5);
                return <g key={index} transform={`translate(${(position + 0.5 - bars.length / 2) * slot},0)`}>
                  <title>{`${measure.label} · ${displayName(index)} · ${rawLabel(raw, measure)}${normalized ? `（归一化 ${label}）` : ""}`}</title>
                  <Rectangle x={-barW / 2} y={top} width={barW} height={round(Math.abs(y(value) - zero))}
                    radius={[tokens.barRadius, tokens.barRadius, 0, 0]} fill={rowColors[index]}
                    stroke={index === protagonistIndex ? tokens.ink : "none"} strokeWidth={1} />
                  <text transform={`translate(0,${labelY})${longValues ? " rotate(-60)" : ""}`} textAnchor={longValues ? "start" : "middle"}
                    fontSize={10} fontWeight={600} fill={tokens.ink}>{label}</text>
                  <CenteredSvgModelAttribution model={row} x={0} y={baseline + 6} size={16} />
                  <text transform={`translate(2,${baseline + 30}) rotate(-52)`} textAnchor="end" fontSize={10} fill={tokens.inkSecondary}>{displayName(index)}</text>
                </g>;
              })}
            </g>;
          })}
        </svg>
      </div>
    </div>
  );
}
