"use client";

import { modelBrand } from "./model-brand";
import { chartSurfaceTokens } from "./chart-theme";
import { PosterBarBands, posterBandSize } from "./poster-bar-bands";

import { useId, useState } from "react";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, Rectangle, ResponsiveContainer, Tooltip } from "recharts";
import { ModelAttributionMark, visibleBasePublishers } from "./model-attribution-mark";
import { CenteredSvgModelAttribution, svgAttributionWidth } from "./svg-model-attribution";
import { formatValue, type ChartMeasure, type MetricChartSpec } from "./chart-library/chart-spec";
import { modelSeriesStyle } from "./chart-library/series-identity";
import { SeriesLegend } from "./chart-library/series-legend";
import { isMatrixEvaluationMeasure, type MatrixOverlayPair, type MatrixParticipation, type MatrixPosterSettings, type NewMatrixParticipant } from "./matrix-store";
import { PosterParticipationEditor } from "./poster-participation-editor";
import { rankMatrixColumns } from "./matrix-rank-distribution";
import { normalizeColumn } from "./weighted-ranking";
import styles from "./builder.module.css";

interface MatrixViewProps {
  spec: MetricChartSpec;
  dark: boolean;
  rowColors?: readonly string[];
}

interface ComparisonProps extends MatrixViewProps {
  rowColors: readonly string[];
  protagonistIndex: number | null;
  comparisonIndex?: number | null;
}

const controlStyle = (tokens: ReturnType<typeof chartSurfaceTokens>) => ({
  border: `1px solid ${tokens.border}`,
  background: tokens.surface,
  color: tokens.ink,
  borderRadius: 6,
  fontSize: 12,
});

const tooltipStyle = (tokens: ReturnType<typeof chartSurfaceTokens>) => ({
  background: tokens.surface,
  color: tokens.ink,
  borderColor: tokens.border,
  borderRadius: 8,
  fontSize: 12,
  fontVariantNumeric: "tabular-nums",
  boxShadow: "0 6px 20px rgba(0,0,0,0.08)",
});

type StackOrder = "asc" | "desc" | "original";

function stackLabel(value: number, measure: ChartMeasure): string {
  return /\(k\)/i.test(measure.label) ? `${Math.round(value)}k` : formatValue(value, measure.format);
}

export function MatrixAaRawStackView({ spec, dark, rowColors }: MatrixViewProps & { rowColors: readonly string[] }) {
  const tokens = chartSurfaceTokens(dark);
  const patternId = useId();
  const [order, setOrder] = useState<StackOrder>(spec.measures[0]?.better === "lower" ? "asc" : "desc");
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
    <div data-export-exclude="true" style={{ textAlign: "right" }}>
      <select id="studio-matrix-raw-stack-sort" style={controlStyle(tokens)} aria-label="堆叠柱排序" value={order}
        onChange={event => setOrder(event.target.value as StackOrder)}>
        <option value="asc">升序 · 越低越好</option><option value="desc">降序 · 越高越好</option><option value="original">原顺序</option>
      </select>
    </div>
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
              return <g key={col}>
                <Rectangle radius={[radius, radius, 0, 0]} x={-barWidth / 2} y={y} width={barWidth} height={h} fill={rowColors[index]} opacity={col === 0 ? 1 : col === 1 ? 0.72 : 0.52} />
                {row.publicApi === false && <Rectangle radius={[radius, radius, 0, 0]} x={-barWidth / 2} y={y} width={barWidth} height={h} fill={`url(#${patternId})`} />}
                {h >= 18 && <text y={y + h / 2} dominantBaseline="central" textAnchor="middle" fontSize={segmentFontSize} fill="#ffffff">{stackLabel(value, spec.measures[col])}</text>}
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

export function MatrixRadarView({ spec, dark, rowColors, rowLabels, selected, hiddenSelectionCount, onToggleRow }: MatrixViewProps & {
  rowLabels: readonly string[];
  selected: readonly number[];
  hiddenSelectionCount: number;
  onToggleRow: (index: number) => void;
}) {
  const tokens = chartSurfaceTokens(dark);
  const [highlight, setHighlight] = useState<string | null>(null);
  const columns = spec.measures.map((measure, index) => normalizeColumn(spec.rows, index, measure.better));
  const data = spec.measures.map((measure, col) => ({ axis: measure.label, ...Object.fromEntries(spec.rows.map((_, row) => [`model${row}`, columns[col][row] === null ? null : columns[col][row] * 100])) }));
  const colors = (rowColors ?? spec.rows.map(row => modelBrand(row).color)).map(color => color.toLowerCase());
  const series = selected.map(index => {
    const label = rowLabels[index];
    const color = colors[index];
    const siblings = rowLabels.filter((_, i) => colors[i] === color);
    return { index, label, color, provider: spec.rows[index].provider, ...modelSeriesStyle(label, siblings) };
  });
  const focused = series.some(item => item.label === highlight) ? highlight : null;
  const flatColumns = spec.measures.flatMap((measure, col) => {
    const values = spec.rows.flatMap(row => row.values[col] == null ? [] : [row.values[col]]);
    return values.length && values.every(value => value === values[0]) ? [{ col, measure, raw: values[0], count: values.length }] : [];
  });

  return <div data-testid="studio-matrix-radar" style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}><div data-export-exclude="true" style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>{spec.rows.map((row, index) => <button key={`${row.provider}-${row.name}-${index}`} type="button" id={`studio-radar-model-${index}`} aria-pressed={selected.includes(index)} disabled={selected.length === 1 && selected.includes(index)} onClick={() => onToggleRow(index)} style={{ ...controlStyle(tokens), boxShadow: selected.includes(index) ? `inset 0 -2px ${colors[index]}` : undefined, padding: "3px 9px", lineHeight: 1.35, cursor: "pointer" }}>{rowLabels[index]}</button>)}</div>
    {hiddenSelectionCount > 0 && <p id="studio-matrix-radar-hidden-selection" role="status" data-export-exclude="true">
      已选模型中有 {hiddenSelectionCount} 个隐藏，重新显示后会恢复绘制。
    </p>}
    {selected.length === 0 ? <p>选择至少一个可见模型查看雷达图。</p> : <>
      <div style={{ width: "100%", height: 360 }}>
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={data} margin={{ top: 20, right: 56, bottom: 20, left: 56 }} outerRadius="68%">
            <PolarGrid stroke={tokens.grid} strokeDasharray={tokens.gridDash} />
            <PolarAngleAxis dataKey="axis" axisLine={false} tickLine={false} tick={{ fill: tokens.muted, fontSize: 11.5 }} />
            <PolarRadiusAxis angle={36} tickCount={5} axisLine={false} domain={[0, 100]} tickLine={false} tick={{ fill: tokens.muted, fontSize: 11.5 }} />
            <Tooltip contentStyle={tooltipStyle(tokens)} />
            {series.map(({ index, label, color, dash, symbol }) => {
              const emphasized = focused === null || focused === label;
              return <Radar isAnimationActive={false} key={index} name={label} dataKey={`model${index}`}
                stroke={color} fill={color} fillOpacity={emphasized ? 0.1 : 0.015} strokeOpacity={emphasized ? 1 : 0.18} strokeWidth={2}
                strokeDasharray={dash === "solid" ? undefined : dash} activeDot={false} connectNulls={false}
                dot={({ cx, cy, index: col }: { cx?: number; cy?: number; index?: number }) => {
                  if (cx === undefined || cy === undefined || col === undefined || columns[col][index] === null) return <g key={col} />;
                  const props = { fill: color, stroke: tokens.surface, opacity: emphasized ? 1 : 0.18 };
                  if (symbol === "square") return <rect key={col} {...props} x={cx - 3} y={cy - 3} width={6} height={6} />;
                  if (symbol === "diamond") return <path key={col} {...props} d={`M${cx} ${cy - 5} l5 5 -5 5 -5 -5 Z`} />;
                  return <circle key={col} {...props} cx={cx} cy={cy} r={3.5} />;
                }} />;
            })}
          </RadarChart>
        </ResponsiveContainer>
      </div>
      <SeriesLegend items={series} selected={focused} onSelect={setHighlight} />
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

export function MatrixSlopeRankView({ spec, dark, rowColors, rowLabels, participation }: MatrixViewProps & {
  rowLabels: readonly string[];
  participation: MatrixParticipation;
}) {
  const tokens = chartSurfaceTokens(dark);
  const [focus, setFocus] = useState<number | null>(null);
  const columns = rankMatrixColumns(spec, participation);
  if (!columns.length) return <p role="status">添加评测分数列后可查看排名变化。</p>;
  const labelWidth = 240;
  const width = labelWidth * 2 + Math.max(240, (columns.length - 1) * 132);
  const height = Math.max(180, 100 + spec.rows.length * 35);
  const x = (col: number) => columns.length === 1 ? width / 2 : labelWidth + (width - labelWidth * 2) * col / (columns.length - 1);
  const y = (rank: number) => 55 + (rank - 1) * 35;
  const color = (index: number) => rowColors?.[index] ?? modelBrand(spec.rows[index]).color;
  const opacity = (index: number) => focus === null || !spec.rows[focus] || focus === index ? 1 : 0.22;
  const edges = columns.length === 1 ? [0] : [0, columns.length - 1];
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
          return before.status === "ranked" && after.status === "ranked" && <line key={column}
            x1={x(i)} y1={y(before.rank)} x2={x(i + 1)} y2={y(after.rank)} stroke={color(index)} strokeWidth={2} />;
        })}
      </g>)}
      {rankGroups.map((groups, col) => [...groups].map(([rank, peers]) => <g key={`${col}-${rank}`}
        data-slope-column={columns[col].column} data-slope-rank={rank} data-slope-peer-count={peers.length}>
        <title>{peers.map(index => rowLabels[index]).join("、")}</title>
        <circle cx={x(col)} cy={y(rank)} r={12} fill={tokens.surface} stroke={peers.length === 1 ? color(peers[0]) : tokens.ink} strokeWidth={2} />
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
            <line x1={x(col) + (left ? -12 : 12)} x2={edge} y1={y(rank)} y2={labelY}
              stroke={color(index)} strokeWidth={1.5} />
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

export function MatrixDeltaBaselineView({ spec, dark, rowColors }: MatrixViewProps) {
  const tokens = chartSurfaceTokens(dark);
  const [selectedBaseline, setBaselineIndex] = useState(0);
  const baselineIndex = Math.min(selectedBaseline, spec.rows.length - 1);
  if (baselineIndex >= 0 && baselineIndex !== selectedBaseline) setBaselineIndex(baselineIndex);
  const baseline = spec.rows[baselineIndex];
  if (!baseline) return <p>没有可比较的模型。</p>;
  const deltas = spec.rows.map(row => spec.measures.map((measure, col) => { const a = row.values[col]; const b = baseline.values[col]; return a == null || b == null ? null : (a - b) * (measure.better === "higher" ? 1 : -1); }));
  const maxima = spec.measures.map((_, col) => Math.max(0, ...deltas.map(row => Math.abs(row[col] ?? 0))));
  return <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}><label data-export-exclude="true" style={{ display: "block", marginBottom: 14 }}>Baseline / 对照模型 <select id="studio-matrix-baseline" value={baselineIndex} onChange={event => setBaselineIndex(Number(event.target.value))} style={{ ...controlStyle(tokens), marginLeft: 8, padding: 6 }}>{spec.rows.map((row, index) => <option key={`${row.provider}-${row.name}-${index}`} value={index}>{row.name}</option>)}</select></label><p>对照模型：<strong>{baseline.name}</strong> · 正值表示更优</p><div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", width: "100%", minWidth: 600, textAlign: "left", fontVariantNumeric: "tabular-nums" }}><thead><tr><th>模型</th>{spec.measures.map((measure, col) => <th key={`${measure.label}-${col}`} style={{ padding: 10 }}>{measure.label}</th>)}<th>胜出项数 (Win / Tie / Loss)</th></tr></thead><tbody>{spec.rows.map((row, index) => { if (index === baselineIndex) return null; const values = deltas[index]; const win = values.filter(value => value !== null && value > 0).length; const tie = values.filter(value => value === 0).length; const loss = values.filter(value => value !== null && value < 0).length; return <tr key={`${row.provider}-${row.name}-${index}`} style={{ borderTop: `1px solid ${tokens.border}` }}><th style={{ padding: 10, borderInlineStart: `4px solid ${rowColors?.[index] ?? modelBrand(row).color}` }}><span style={{ display: "flex", gap: 6, alignItems: "center" }}><ModelAttributionMark model={row} size={20} />{row.name}</span></th>{values.map((value, col) => { const color = value === null || value === 0 ? (tokens.inkSecondary) : value > 0 ? (tokens.positive) : (tokens.negative); return <td key={col} style={{ padding: 10, minWidth: 125 }}><span style={{ color, fontWeight: 700, borderRadius: 999, background: value === null || value === 0 ? "transparent" : value > 0 ? tokens.positiveBg : tokens.negativeBg, padding: "3px 6px" }} title={value === null ? "缺少数据" : value.toString()}>{value === null ? "—" : `${value > 0 ? "+" : ""}${formatValue(value, spec.measures[col].format === "date" ? "number" : spec.measures[col].format)}`}</span><div style={{ position: "relative", height: 6, marginTop: 7, background: tokens.subtleSurface }}><span style={{ position: "absolute", left: "50%", height: "100%", borderLeft: `1px solid ${tokens.baseline}` }} />{value !== null && maxima[col] > 0 && <span style={{ position: "absolute", left: value < 0 ? `${50 - Math.abs(value) / maxima[col] * 50}%` : "50%", width: `${Math.abs(value) / maxima[col] * 50}%`, height: "100%", background: color, borderRadius: value < 0 ? `${tokens.barRadius}px 0 0 ${tokens.barRadius}px` : `0 ${tokens.barRadius}px ${tokens.barRadius}px 0` }} />}</div></td>; })}<td style={{ padding: 10 }}>{win} / {tie} / {loss}</td></tr>; })}</tbody></table></div></div>;
}

function modelOrder(spec: MetricChartSpec, protagonist: number | null): number[] {
  const indices = spec.rows.map((_, index) => index);
  return protagonist !== null && spec.rows[protagonist]
    ? [protagonist, ...indices.filter(index => index !== protagonist)]
    : indices;
}

function ModelLegend({ spec, rowColors, protagonistIndex, comparisonIndex, order, dark, numbered, rowLabels }: ComparisonProps & { order: readonly number[]; numbered?: boolean; rowLabels?: readonly string[] }) {
  const tokens = chartSurfaceTokens(dark);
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

function numericUnit(measure: ChartMeasure): string {
  if (measure.format !== "number") return "";
  return measure.label.match(/[（(]\s*(tok\/s|tokens?\/s|ms|s|秒|毫秒)\s*[)）]/i)?.[1] ?? "";
}

function nativeValue(value: number | null, measure: ChartMeasure): string {
  if (value === null) return "—";
  const unit = numericUnit(measure);
  return formatValue(value, measure.format) + (unit ? ` ${unit}` : "");
}

export function MatrixBenchmarkGroupedView(props: ComparisonProps) {
  const { spec, dark, rowColors, protagonistIndex } = props;
  const tokens = chartSurfaceTokens(dark);
  const order = modelOrder(spec, protagonistIndex);
  const sameFormat = spec.measures.every(measure =>
    measure.format === spec.measures[0].format && numericUnit(measure) === numericUnit(spec.measures[0]));
  const [mixedScale, setMixedScale] = useState<"raw" | "normalized">("normalized");
  const normalized = !sameFormat && mixedScale === "normalized";
  const [sort, setSort] = useState<"model" | "desc">("model");
  const clusters = spec.measures.map((measure, col) => {
    const scores = normalized ? normalizeColumn(spec.rows, col, measure.better) : null;
    const bars = order.flatMap(index => {
      const row = spec.rows[index];
      const raw = row.values[col];
      const score = scores ? scores[index] : raw;
      if (raw == null || score == null) return [];
      const value = normalized ? score * 100 : raw;
      const label = normalized ? formatValue(value, "number") : nativeValue(raw, measure);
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
    const label = formatValue(value, sameFormat ? spec.measures[0]?.format ?? "number" : "number");
    return { y: y(value), label };
  });
  const nameWidth = Math.max(0, ...bars.map(({ row }) => Array.from(row.name).reduce(
    (width, char) => width + (char.charCodeAt(0) > 127 ? 10 : 7), 0)));
  const left = Math.max(48, Math.ceil(nameWidth * 0.62), ...ticks.map(tick => tick.label.length * 7 + 14));
  const height = baseline + 40 + Math.ceil(nameWidth * 0.79);
  const clusterWidth = Math.max(slot, ...clusters.map(({ bars, measure }) =>
    Math.max(bars.length * slot, measure.label.length * 12 + 20)));
  const width = left + clusters.length * (clusterWidth + clusterGap) + 16;

  return (
    <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}>
      <div data-export-exclude="true" style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        {!sameFormat && <label>纵轴刻度 <select id="studio-matrix-benchmark-scale" style={controlStyle(tokens)} value={mixedScale}
          onChange={event => setMixedScale(event.target.value === "raw" ? "raw" : "normalized")}>
          <option value="raw">原始分值</option><option value="normalized">归一化 0–100</option>
        </select></label>}
        <label>簇内排序：<select id="studio-matrix-benchmark-sort" style={controlStyle(tokens)} value={sort}
          onChange={event => setSort(event.target.value === "desc" ? "desc" : "model")}>
          <option value="model">保持模型顺序</option><option value="desc">按该基准降序</option>
        </select></label>
      </div>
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
            const pillWidth = measure.label.length * 12 + 20;
            const divider = (clusterWidth + clusterGap) / 2;
            return <g key={col} transform={`translate(${center},0)`}>
              {col < clusters.length - 1 && <line x1={divider} x2={divider} y1={4} y2={baseline}
                stroke={tokens.border} strokeDasharray={tokens.gridDash} />}
              <rect x={-pillWidth / 2} y={3} width={pillWidth} height={24} rx={12} fill={tokens.subtleSurface} stroke={tokens.border} />
              <text y={19} textAnchor="middle" fill={tokens.ink} fontWeight={700} fontSize={12}>{measure.label}</text>
              {bars.map(({ row, index, raw, value, label }, position) => {
                const top = Math.min(zero, y(value));
                const labelY = round(top - 5);
                return <g key={index} transform={`translate(${(position + 0.5 - bars.length / 2) * slot},0)`}>
                  <title>{`${measure.label} · ${row.name} · ${nativeValue(raw, measure)}${normalized ? `（归一化 ${label}）` : ""}`}</title>
                  <Rectangle x={-barW / 2} y={top} width={barW} height={round(Math.abs(y(value) - zero))}
                    radius={[tokens.barRadius, tokens.barRadius, 0, 0]} fill={rowColors[index]}
                    stroke={index === protagonistIndex ? tokens.ink : "none"} strokeWidth={1} />
                  <text transform={`translate(0,${labelY})${longValues ? " rotate(-60)" : ""}`} textAnchor={longValues ? "start" : "middle"}
                    fontSize={10} fontWeight={600} fill={tokens.ink}>{label}</text>
                  <CenteredSvgModelAttribution model={row} x={0} y={baseline + 6} size={16} />
                  <text transform={`translate(2,${baseline + 30}) rotate(-52)`} textAnchor="end" fontSize={10} fill={tokens.inkSecondary}>{row.name}</text>
                </g>;
              })}
            </g>;
          })}
        </svg>
      </div>
    </div>
  );
}

interface PosterProps extends ComparisonProps {
  posterSettings: MatrixPosterSettings;
  overlayPair: MatrixOverlayPair | undefined;
  onPosterSettingsChange: (patch: Partial<MatrixPosterSettings>) => void;
  participation: MatrixParticipation;
  onMetricParticipationChange: (metric: number, rows: readonly number[] | null) => Promise<boolean>;
  onMetricScoreChange: (metric: number, row: number, score: number | null) => Promise<boolean>;
  onAddMetricParticipant: (metric: number, participant: NewMatrixParticipant) => Promise<boolean>;
}

const toolsSuffix = /\s+(?:[（(]\s*)?(?:w\s*\/\s*tools?|with\s+tools?|工具增强|工具版)[)）]?$/i;
const enhancedSuffix = /\s+(?:[（(]\s*)?(?:enhanced|增强版|增强)[)）]?$/i;
const baseSuffix = /\s+(?:[（(]\s*)?(?:no\s+tools?|without\s+tools?|w\s*\/\s*o\s+tools?|基础版)[)）]?$/i;

function posterOverlayPairs(measures: readonly ChartMeasure[], configured: MatrixOverlayPair | undefined): MatrixOverlayPair[] {
  const pairs: MatrixOverlayPair[] = [];
  const paired = new Set<number>();

  function addPair(base: number, enhanced: number) {
    const lower = measures[base];
    const upper = measures[enhanced];
    if (!lower || !upper || base === enhanced || paired.has(base) || paired.has(enhanced) ||
      ![lower, upper].every(measure => isMatrixEvaluationMeasure(measure) && measure.better === "higher" && measure.scale === "linear") ||
      lower.format !== upper.format || numericUnit(lower) !== numericUnit(upper)) return;
    pairs.push({ base, enhanced });
    paired.add(base);
    paired.add(enhanced);
  }

  if (configured) addPair(configured.base, configured.enhanced);
  measures.forEach(({ label }, enhanced) => {
    const stem = label.replace(toolsSuffix, "").replace(enhancedSuffix, "");
    if (stem === label) return;
    const base = measures.findIndex(measure => measure.label.replace(baseSuffix, "").trim().toLowerCase() === stem.trim().toLowerCase());
    addPair(base, enhanced);
  });
  return pairs;
}

interface PosterBarScores {
  base: number | null;
  enhanced: number | null;
}

function PosterVerticalBars({ spec, dark, rowColors, protagonistIndex, comparisonIndex, col, enhancedCol, scores, order, range, overview, capacity, numbered, posterSettings }: ComparisonProps & {
  col: number;
  enhancedCol: number | undefined;
  scores: ReadonlyMap<number, PosterBarScores>;
  order: readonly number[];
  range: { min: number; max: number };
  overview: boolean;
  capacity: number;
  numbered?: boolean;
  posterSettings: MatrixPosterSettings;
}) {
  const tokens = chartSurfaceTokens(dark);
  const measure = spec.measures[col];
  const enhancedMeasure = enhancedCol === undefined ? undefined : spec.measures[enhancedCol];
  const caption = enhancedMeasure && (toolsSuffix.test(enhancedMeasure.label) ? "w/ Tools" : "增强");
  const { min, max } = range;
  const { showTopLogos, showBottomLogos } = posterSettings;
  const plotHeight = order.length > capacity ? 120 : overview ? 212 : 150;
  const logoSize = 17;
  const step = plotHeight / (max - min || 1);
  const plotTop = enhancedMeasure ? 65 : showTopLogos ? 49 : 27;
  const baseline = -min * step;
  const toHeight = (value: number) => (value - min) * step;

  return <PosterBarBands order={order} capacity={capacity} baselineY={plotTop + plotHeight - baseline} baselineColor={tokens.baseline}
    renderBar={index => {
      const row = spec.rows[index];
      const { base, enhanced } = scores.get(index) ?? { base: null, enhanced: null };
      const value = base ?? enhanced;
      const color = rowColors[index];
      const endpoint = toHeight(value ?? 0);
      const bottom = Math.min(baseline, endpoint);
      const top = Math.max(baseline, endpoint);
      const height = top - bottom;
      const extension = base !== null && enhanced !== null && base >= 0 && enhanced > base;
      const enhancedEndpoint = enhanced === null ? endpoint : toHeight(enhanced);
      const barTop = Math.max(top, enhancedEndpoint);
      const highlighted = index === protagonistIndex || index === comparisonIndex;
      const neutral = !highlighted && (color.toLowerCase() === "#cbd5e1" || color.toLowerCase() === "#475569");
      const accent = `color-mix(in srgb, ${color} ${neutral ? 80 : 70}%, ${neutral ? "var(--ink-secondary)" : "#ffffff"})`;
      const corners = `${tokens.barRadius}px ${tokens.barRadius}px 0 0`;
      const barStyle = { left: 0, right: 0, marginInline: "auto", width: "82%", maxWidth: overview ? 60 : 36 };
      const drawLogo = showTopLogos && value !== null;
      const logoInside = height >= logoSize + 9;
      const logoBottom = logoInside ? top - logoSize - 5 : barTop + 5;
      const scoreBottom = drawLogo && !logoInside ? logoBottom + logoSize + 7 : barTop + 6;
      const label = nativeValue(base, measure);
      const enhancedLabel = enhancedMeasure && enhanced !== null ? nativeValue(enhanced, enhancedMeasure) : undefined;
      const baseLabelInside = height >= (drawLogo && logoInside ? logoSize + 26 : 19);
      return <div key={index} data-poster-model={row.name} style={{ minWidth: 0, textAlign: "center" }}>
        <div title={`${row.name} · ${measure.label} ${label}${enhancedLabel ? ` · ${enhancedMeasure?.label} ${enhancedLabel}` : ""}`}
          style={{ position: "relative", height: plotTop + plotHeight, fontSize: 11 }}>
          {height > 0 && <span aria-hidden="true" data-poster-base-bar style={{ position: "absolute", ...barStyle, bottom, height,
            background: base === null ? accent : color, borderRadius: value !== null && value < 0 ? `0 0 ${tokens.barRadius}px ${tokens.barRadius}px` : extension ? 0 : corners }} />}
          {extension && <span aria-hidden="true" data-poster-overlay-segment style={{ position: "absolute", ...barStyle,
            bottom: endpoint, height: enhancedEndpoint - endpoint, background: accent, borderRadius: corners }} />}
          {enhanced !== null && base !== null && !extension && enhanced !== base &&
            <span aria-hidden="true" style={{ position: "absolute", ...barStyle, bottom: enhancedEndpoint, height: 2, background: accent }} />}
          {value === 0 && <span aria-hidden="true" style={{ position: "absolute", bottom: baseline - 2, left: 0, right: 0, marginInline: "auto", width: 5, height: 5, borderRadius: "50%", background: color }} />}
          <div className={styles.posterBarLabel} style={{ bottom: scoreBottom, color: value === null ? "var(--muted)" : undefined }}>
            {enhancedLabel && caption && <span data-poster-overlay-caption title={enhancedMeasure?.label}>{caption}</span>}
            <strong data-poster-score>{enhancedLabel ?? label}</strong>
            {enhancedLabel && base !== null && !baseLabelInside && <small data-poster-base-score>{label} 基础</small>}
          </div>
          {enhancedLabel && base !== null && baseLabelInside && <span data-poster-base-score className={styles.posterBaseLabel}
            style={{ bottom: drawLogo ? logoBottom - 15 : top - 15 }}>{label}</span>}
          {drawLogo && <span data-poster-top-logo data-poster-logo-inside={logoInside} className={styles.posterLogo} style={{ bottom: logoBottom }}>
            <ModelAttributionMark model={row} size={logoSize} />
          </span>}
        </div>
        {(showBottomLogos || numbered || posterSettings.showModelNames) && <div style={{ paddingTop: 5, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, color: tokens.inkSecondary, overflowWrap: "anywhere", fontSize: 10, lineHeight: 1.25 }}>
          {showBottomLogos && <span data-poster-bottom-logo><ModelAttributionMark model={row} size={15} /></span>}
          {posterSettings.showModelNames && <span data-poster-model-name>{row.name}</span>}
          {numbered && <span data-poster-number title={row.name}>#{index + 1}</span>}
        </div>}
      </div>;
    }} />;
}

export function MatrixMultiPanelPosterView(props: PosterProps) {
  const { spec, dark, rowColors, protagonistIndex, comparisonIndex, participation, posterSettings, overlayPair,
    onPosterSettingsChange: updateSettings, onMetricParticipationChange, onAddMetricParticipant, onMetricScoreChange } = props;
  const tokens = chartSurfaceTokens(dark);
  const [editingMetric, setEditingMetric] = useState<number | null>(null);
  const order = modelOrder(spec, protagonistIndex);
  const { facetBy, columns, orientation, overviewMetricIndex, showTopLogos, showBottomLogos, stackOverlays } = posterSettings;
  const vertical = orientation === "vertical";
  const measures = spec.measures.map((measure, col) => ({ measure, col }));
  const availablePairs = posterOverlayPairs(spec.measures, overlayPair);
  const pairs = facetBy === "benchmark" && stackOverlays !== false ? availablePairs : [];
  const pairedOverview = pairs.find(pair => pair.enhanced === overviewMetricIndex)?.base ?? overviewMetricIndex;
  const overviewOptions = measures.filter(({ measure, col }) => isMatrixEvaluationMeasure(measure) && !pairs.some(pair => pair.enhanced === col));
  const selectedOverview = overviewOptions.find(({ col }) => col === pairedOverview);
  const overview = facetBy === "benchmark" ? selectedOverview?.col ?? null : null;
  const suggestedOverview = overviewOptions.find(({ measure }) => /^(overall|总览|总分|综合评分|综合得分)$/i.test(measure.label.trim())) ?? overviewOptions[0];
  const benchmarkPanels = measures.filter(({ col }) => !pairs.some(pair => pair.enhanced === col)).map(panel => {
    const enhancedCol = pairs.find(pair => pair.base === panel.col)?.enhanced;
    const lower = new Set(participation[panel.col] ?? order);
    const upper = new Set(enhancedCol === undefined ? [] : participation[enhancedCol] ?? order);
    const members = order.filter(index => lower.has(index) || upper.has(index));
    const scores = new Map(members.map(index => [index, {
      base: lower.has(index) ? spec.rows[index].values[panel.col] ?? null : null,
      enhanced: enhancedCol !== undefined && upper.has(index) ? spec.rows[index].values[enhancedCol] ?? null : null,
    }]));
    return { ...panel, members, enhancedCol, scores };
  });
  const detailPanels = benchmarkPanels.filter(({ col }) => col !== overview);
  const overviewPanel = benchmarkPanels.find(({ col }) => col === overview);
  const panels = overviewPanel ? [overviewPanel, ...detailPanels] : detailPanels;
  const visibleParticipants = new Set<number>();
  for (const { members } of panels) {
    for (const index of members) visibleParticipants.add(index);
  }
  const visibleOrder = order.filter(index => visibleParticipants.has(index));
  const gridCount = Math.max(1, Math.min(columns, facetBy === "model" ? order.length : detailPanels.length));
  const bandSize = posterBandSize(gridCount === 4 ? 4 : gridCount === 3 ? 3 : 2);
  const hasVerticalPanels = vertical || pairs.length > 0;
  const numbered = facetBy === "benchmark" && hasVerticalPanels && !posterSettings.showModelNames
    && (panels.some(({ col, enhancedCol }) => participation[col] !== undefined || enhancedCol !== undefined) || visibleOrder.length > bandSize);
  const widestPanel = Math.max(0, ...detailPanels.map(({ members }) => members.length));
  const barCorners = vertical ? `${tokens.barRadius}px ${tokens.barRadius}px 0 0` : `0 ${tokens.barRadius}px ${tokens.barRadius}px 0`;
  const panelWidth = facetBy === "model"
    ? (vertical ? Math.max(240, spec.measures.length * 76 + 24) : 290)
    : (hasVerticalPanels ? Math.max(214, Math.min(widestPanel, bandSize) * (gridCount === 4 ? 43 : 52) + 24) : 290);
  const participatingRows = spec.measures.map((_, col) => new Set(participation[col] ?? order));
  const normalizedCols = spec.measures.map((measure, col) => normalizeColumn(
    spec.rows.map((row, index) => participatingRows[col].has(index) ? row : { ...row, values: [] }), col, measure.better));
  const ranksByCol = spec.measures.map((measure, col) => {
    const valid = spec.rows.flatMap((row, index) => !participatingRows[col].has(index) || row.values[col] == null ? [] : [row.values[col]]);
    valid.sort((a, b) => (measure.better === "higher" ? b - a : a - b));
    return valid;
  });

  return (
    <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}>
      <div data-export-exclude="true" style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        <button id="studio-matrix-poster-preset-overview" type="button" style={controlStyle(tokens)} disabled={!suggestedOverview}
          onClick={() => updateSettings({ facetBy: "benchmark", orientation: "vertical", columns: 2,
            overviewMetricIndex: selectedOverview?.col ?? suggestedOverview.col, showTopLogos: true, showBottomLogos: false, showModelNames: true })}>总览＋分项</button>
        <button id="studio-matrix-poster-preset-four-column" type="button" style={controlStyle(tokens)}
          onClick={() => updateSettings({ facetBy: "benchmark", orientation: "vertical", columns: 4,
            overviewMetricIndex: null, showTopLogos: true, showBottomLogos: false, showModelNames: false })}>四列领域对比</button>
        <label>分面维度 <select id="studio-matrix-poster-facet" style={controlStyle(tokens)} value={facetBy} onChange={event => updateSettings({ facetBy: event.target.value === "model" ? "model" : "benchmark" })}>
          <option value="benchmark">按测评榜单（每卡=1 榜单）</option>
          <option value="model">按模型档案（每卡=1 模型）</option>
        </select></label>
        <label>海报布局 <select id="studio-matrix-poster-columns" style={controlStyle(tokens)} value={columns} onChange={event => {
          const value = Number(event.target.value);
          if (value === 2 || value === 3 || value === 4) updateSettings({ columns: value });
        }}>
          <option value={2}>2 列</option><option value={3}>3 列</option><option value={4}>4 列</option>
        </select></label>
        <label>图形 <select id="studio-matrix-poster-orientation" style={controlStyle(tokens)} value={orientation} onChange={event => updateSettings({ orientation: event.target.value === "vertical" ? "vertical" : "horizontal" })}>
          <option value="horizontal">横向条形</option><option value="vertical">竖向柱图</option>
        </select></label>
        {facetBy === "benchmark" && <>
          {availablePairs.length > 0 && <label><input id="studio-matrix-poster-stack-overlays" type="checkbox" checked={stackOverlays !== false}
            onChange={event => updateSettings({ stackOverlays: event.target.checked })} /> 堆叠增强分</label>}
          <label>跨行总览 <select id="studio-matrix-poster-overview" style={controlStyle(tokens)} value={overview ?? ""}
            onChange={event => updateSettings({ overviewMetricIndex: event.target.value === "" ? null : Number(event.target.value) })}>
            <option value="">无</option>
            {overviewOptions.map(({ measure, col }) => <option key={col} value={col}>{measure.label}</option>)}
          </select></label>
          {hasVerticalPanels && <>
            <label><input id="studio-matrix-poster-top-logos" type="checkbox" checked={showTopLogos}
              onChange={event => updateSettings({ showTopLogos: event.target.checked })} /> 柱内 Logo</label>
            <label><input id="studio-matrix-poster-bottom-logos" type="checkbox" checked={showBottomLogos}
              onChange={event => updateSettings({ showBottomLogos: event.target.checked })} /> 柱底 Logo</label>
            <label><input id="studio-matrix-poster-model-names" type="checkbox" checked={posterSettings.showModelNames}
              onChange={event => updateSettings({ showModelNames: event.target.checked })} /> 柱底模型名</label>
          </>}
        </>}
      </div>
      {facetBy === "benchmark" && visibleOrder.length > 0 && <ul className={styles.posterLegend} aria-label="模型图例">
        {visibleOrder.map(index => <li key={index} data-legend-row={index}>
          <span aria-hidden="true" style={{ background: rowColors[index] }} />
          {numbered && <small>#{index + 1}</small>}
          <strong>{spec.rows[index].name}</strong>
        </li>)}
      </ul>}
      <p data-testid="studio-poster-coverage-legend" style={{ fontSize: 12, color: tokens.muted }}>已测数按本领域参评名单统计。— 为未测，0 为有效分数。</p>
      <div style={{ overflowX: "auto" }}>
        <div id="studio-matrix-poster-grid" style={{ display: "grid", gridTemplateColumns: `repeat(${gridCount}, minmax(0, 1fr))`, minWidth: panelWidth * gridCount + 12 * (gridCount - 1), gap: 12, paddingBlock: 12 }}>
          {facetBy === "model" ? order.map(rowIndex => {
            const row = spec.rows[rowIndex];
            const color = rowColors[rowIndex];
            const isHero = rowIndex === protagonistIndex;
            return (
              <section key={rowIndex} style={{ border: `1px solid ${isHero ? color : tokens.border}`, borderTop: `3px solid ${color}`, borderRadius: 8, padding: 12 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 10 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: 14 }}>
                    <ModelAttributionMark model={row} size={18} />
                    <span>{row.name}</span>
                  </span>
                  <span style={{ fontSize: 11, color: tokens.muted }}>{isHero ? "★ 主角" : rowIndex === comparisonIndex ? "对照" : row.provider}</span>
                </div>
                <div style={{ display: "grid", gap: 8, gridTemplateColumns: vertical ? `repeat(${spec.measures.length}, minmax(0, 1fr))` : "1fr" }}>
                  {spec.measures.map((measure, col) => {
                    const included = participatingRows[col].has(rowIndex);
                    const value = included ? row.values[col] ?? null : null;
                    const norm = normalizedCols[col][rowIndex] ?? null;
                    const pct = norm === null ? 0 : Math.max(8, Math.round(norm * 100));
                    const rankIdx = value === null ? -1 : ranksByCol[col].indexOf(value);
                    const rankTag = rankIdx >= 0 ? `#${rankIdx + 1}` : "—";
                    const bar = (
                      <div style={{ position: "relative", height: vertical ? 92 : 8, background: tokens.subtleSurface, borderRadius: barCorners, margin: vertical ? "0 auto" : "4px 0", width: vertical ? 28 : "100%", overflow: "hidden" }}>
                        {value !== null && (
                          <span style={{ position: "absolute", background: color, borderRadius: barCorners, ...(vertical ? { left: 0, bottom: 0, width: "100%", height: `${pct}%` } : { left: 0, top: 0, height: "100%", width: `${pct}%` }) }} />
                        )}
                      </div>
                    );
                    const amount = <strong>{included ? nativeValue(value, measure) : "未参评"} {rankIdx >= 0 && <small style={{ fontWeight: 500, opacity: 0.72 }}>{rankTag}</small>}</strong>;
                    return (
                      <div key={col} style={{ fontSize: 11, textAlign: vertical ? "center" : "left" }}>
                        {vertical ? <><div style={{ marginBottom: 4 }}>{amount}</div>{bar}<div className={styles.posterBenchmarkBadge}>{measure.label}</div></>
                          : <><div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 6 }}><span>{measure.label}</span>{amount}</div>{bar}</>}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          }) : panels.map(({ measure, col, members, enhancedCol, scores }) => {
            const values = [...scores.values()].flatMap(({ base, enhanced }) => [base, enhanced].filter(value => value !== null));
            const { min, max } = values.reduce((range, value) => ({ min: Math.min(range.min, value), max: Math.max(range.max, value) }), { min: 0, max: 0 });
            const span = max - min || 1;
            const zero = -min / span * 100;
            const columnIndices = enhancedCol === undefined ? [col] : [col, enhancedCol];
            const enhancedMeasure = enhancedCol === undefined ? undefined : spec.measures[enhancedCol];
            return (
              <section key={col} data-poster-metric={col} data-poster-overview={col === overview ? "true" : undefined}
                data-poster-enhanced-metric={enhancedCol} aria-labelledby={`studio-poster-benchmark-title-${col}`}
                className={styles.posterPanel} style={{ gridColumn: col === overview ? "1 / -1" : undefined }}>
                <div className={styles.posterPanelToolbar} data-export-exclude="true">{columnIndices.map((index, position) => {
                  const label = spec.measures[index].label;
                  const count = participation[index]?.length ?? order.length;
                  return <button key={index} id={`studio-matrix-poster-participants-${index}`} type="button"
                    aria-haspopup="dialog" aria-label={`${label} 参评对象，${count} 项`}
                    style={{ ...controlStyle(tokens), padding: "2px 7px", cursor: "pointer" }} onClick={() => setEditingMetric(index)}>
                    {enhancedCol === undefined ? "参评对象" : position === 0 ? "基础参评" : "增强参评"} · {count} 项
                  </button>;
                })}</div>
                <small data-testid={`studio-poster-coverage-${col}`} style={{ color: tokens.muted }}>
                  {columnIndices.map((index, position) => {
                    const measured = [...participatingRows[index]].filter(row => spec.rows[row].values[index] != null).length;
                    const label = enhancedCol === undefined ? "" : position === 0 ? "基础" : "增强";
                    return `${label}已测 ${measured}/${participatingRows[index].size}`;
                  }).join(" · ")}
                </small>
                {members.length === 0 ? <p data-poster-empty-roster style={{ margin: 0, fontSize: 12, color: tokens.muted }}>暂无参评对象</p>
                  : vertical || enhancedCol !== undefined ? <PosterVerticalBars {...props} col={col} enhancedCol={enhancedCol} scores={scores} order={members} numbered={numbered}
                    range={{ min, max }} overview={col === overview} capacity={bandSize * (col === overview ? gridCount : 1)} /> :
                <div style={{ display: "grid", gap: 8 }}>
                  {members.map(index => {
                    const row = spec.rows[index];
                    const value = row.values[col] ?? null;
                    const start = Math.min(zero, ((value ?? 0) - min) / span * 100);
                    const length = Math.abs(value ?? 0) / span * 100;
                    const bar = <div style={{ position: "relative", height: 8, background: tokens.subtleSurface, margin: "4px 0" }}>
                      {value !== null && <span style={{ position: "absolute", background: rowColors[index], borderRadius: barCorners, boxShadow: dark ? `inset 0 0 0 1px ${tokens.muted}` : undefined,
                        left: `${start}%`, width: `${length}%`, height: "100%" }} />}
                      <span style={{ position: "absolute", background: tokens.baseline, left: `${zero}%`, width: 1, height: "100%" }} />
                      {value !== null && <i style={{ position: "absolute", background: rowColors[index], border: `1px solid ${tokens.ink}`, borderRadius: "50%", width: 6, height: 6,
                        top: "50%", left: `${(value - min) / span * 100}%`, transform: "translate(-50%,-50%)" }} />}
                    </div>;
                    const identity = <span style={{ display: "inline-flex", alignItems: "center", gap: 4, overflowWrap: "anywhere" }}>
                      <ModelAttributionMark model={row} size={15} />{row.name}
                    </span>;
                    const amount = <strong data-poster-score>{nativeValue(value, measure)}</strong>;
                    return <div key={index} data-poster-model={row.name} style={{ fontSize: 11 }}>
                      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 6 }}>{identity}{amount}</div>{bar}
                    </div>;
                  })}
                </div>}
                <div className={styles.posterPanelCaption}>
                  <h3 id={`studio-poster-benchmark-title-${col}`} data-poster-benchmark-badge className={styles.posterBenchmarkBadge}>{measure.label}</h3>
                  {enhancedMeasure && !toolsSuffix.test(enhancedMeasure.label) && <small>{enhancedMeasure.label}</small>}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      {editingMetric !== null && spec.measures[editingMetric] && <PosterParticipationEditor key={editingMetric}
        measure={spec.measures[editingMetric]} metricIndex={editingMetric} rows={spec.rows} selected={participation[editingMetric]}
        onClose={() => setEditingMetric(null)} onChange={members => onMetricParticipationChange(editingMetric, members)}
        onAdd={participant => onAddMetricParticipant(editingMetric, participant)}
        onScoreChange={(row, score) => onMetricScoreChange(editingMetric, row, score)} />}
    </div>
  );
}
