"use client";

import { modelBrand } from "./model-brand";
import { chartSurfaceTokens } from "./chart-theme";
import { PosterBarBands, posterBandSize } from "./poster-bar-bands";

import { useId, useState } from "react";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, Rectangle, ResponsiveContainer, Tooltip } from "recharts";
import { ProviderMark } from "./chart-tooltip";
import { formatValue, type ChartMeasure, type MetricChartSpec } from "./chart-library/chart-spec";
import { isPosterMetric, type MatrixParticipation, type MatrixPosterSettings, type NewMatrixParticipant } from "./matrix-store";
import { PosterParticipationEditor } from "./poster-participation-editor";
import { useRowSelection } from "./use-row-selection";
import { normalizeColumn } from "./weighted-ranking";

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
  const slot = 36;
  const leftOffset = 82;
  const width = Math.max(360, leftOffset + rows.length * slot + 36);
  const height = baseline + 175;
  const barWidth = 27;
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
      <svg role="img" aria-label={`AA 原始堆叠柱图 · ${spec.title}`} viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", minWidth: width, display: "block" }}>
        <defs><pattern id={patternId} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="#fff" strokeOpacity=".62" strokeWidth="2" />
        </pattern></defs>
        {[0, 1, 2, 3, 4].map(tick => <line key={tick} x1={leftOffset - 22} x2={width - 14}
          y1={baseline - tick * plotHeight / 4} y2={baseline - tick * plotHeight / 4} stroke={tokens.grid} strokeDasharray={tokens.gridDash} />)}
        {rows.map(({ row, index, segments, total, complete }, position) => {
          const x = leftOffset + position * slot;
          const top = baseline - total / maximum * plotHeight;
          return <g key={index} transform={`translate(${x},0)`} data-stack-model={row.name}>
            <title>{row.name} · {segments.map(({ value, col }) =>
              `${spec.measures[col].label}: ${value === null ? "—" : stackLabel(value, spec.measures[col])}`).join(" / ")}</title>
            <text y={top - 5} fill={tokens.ink} textAnchor="middle" fontSize={11}>{complete ? stackLabel(total, first) : "—"}</text>
            {segments.map(({ col, value, end }) => {
              if (value === null) return null;
              const y = baseline - end / maximum * plotHeight;
              const h = value / maximum * plotHeight;
              const radius = end === total ? tokens.barRadius : 0;
              return <g key={col}>
                <Rectangle radius={[radius, radius, 0, 0]} x={-barWidth / 2} y={y} width={barWidth} height={h} fill={rowColors[index]} opacity={col === 0 ? 1 : col === 1 ? 0.72 : 0.52} />
                {row.publicApi === false && <Rectangle radius={[radius, radius, 0, 0]} x={-barWidth / 2} y={y} width={barWidth} height={h} fill={`url(#${patternId})`} />}
                {h >= 18 && <text y={y + h / 2} dominantBaseline="central" textAnchor="middle" fontSize={10} fill="#ffffff">{stackLabel(value, spec.measures[col])}</text>}
              </g>;
            })}
            <foreignObject x={-9} y={baseline + 6} width={18} height={18}><ProviderMark provider={row.provider} modelName={row.name} size={18} /></foreignObject>
            <text transform={`translate(2,${baseline + 32}) rotate(-65)`} textAnchor="end" fontSize={11.5} fill={tokens.muted}>{row.name}</text>
          </g>;
        })}
      </svg>
    </div>
  </div>;
}

export function MatrixRadarView({ spec, dark, rowColors }: MatrixViewProps) {
  const tokens = chartSurfaceTokens(dark);
  const [selected, setSelected] = useRowSelection(spec.rows.length, 5, 1);
  const columns = spec.measures.map((measure, index) => normalizeColumn(spec.rows, index, measure.better));
  const data = spec.measures.map((measure, col) => ({ axis: measure.label, ...Object.fromEntries(spec.rows.map((_, row) => [`model${row}`, columns[col][row] === null ? null : columns[col][row] * 100])) }));
  const colors = rowColors ?? spec.rows.map(row => modelBrand(row).color);
  return <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}><div data-export-exclude="true" style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>{spec.rows.map((row, index) => <button key={`${row.provider}-${row.name}-${index}`} type="button" id={`studio-radar-model-${index}`} aria-pressed={selected.includes(index)} onClick={() => setSelected(current => current.includes(index) ? current.length > 1 ? current.filter(value => value !== index) : current : [...current, index])} style={{ ...controlStyle(tokens), boxShadow: selected.includes(index) ? `inset 0 -2px ${colors[index]}` : undefined, padding: "3px 9px", lineHeight: 1.35, cursor: "pointer" }}>{row.name}</button>)}</div>
    <div style={{ width: "100%", height: 360 }}>
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={data} margin={{ top: 20, right: 56, bottom: 20, left: 56 }} outerRadius="68%">
          <PolarGrid stroke={tokens.grid} strokeDasharray={tokens.gridDash} />
          <PolarAngleAxis dataKey="axis" axisLine={false} tickLine={false} tick={{ fill: tokens.muted, fontSize: 11.5 }} />
          <PolarRadiusAxis angle={36} tickCount={5} axisLine={false} domain={[0, 100]} tickLine={false} tick={{ fill: tokens.muted, fontSize: 11.5 }} />
          <Tooltip contentStyle={tooltipStyle(tokens)} />
          {selected.map(index => <Radar isAnimationActive={false} key={index} name={spec.rows[index].name} dataKey={`model${index}`}
            stroke={colors[index]} fill={colors[index]} fillOpacity={0.1} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />)}
        </RadarChart>
      </ResponsiveContainer>
    </div>
    <ModelLegend spec={spec} rowColors={colors} protagonistIndex={null} order={selected} dark={dark} />
    <small style={{ color: tokens.muted }}>各指标按列归一化至 0–100；数值越高表示表现越好。</small>
  </div>;
}

export function MatrixSlopeRankView({ spec, dark, rowColors }: MatrixViewProps) {
  const tokens = chartSurfaceTokens(dark);
  const [focus, setFocus] = useState<number | null>(null);
  const ranks = spec.measures.map((measure, col) => spec.rows.map((row, index) => ({ index, value: row.values[col] ?? null })).filter((item): item is { index: number; value: number } => item.value !== null).sort((a, b) => measure.better === "higher" ? b.value - a.value : a.value - b.value).map((item, _index, sorted) => ({ ...item, slot: _index + 1, rank: sorted.findIndex(other => other.value === item.value) + 1 })));
  const width = Math.max(760, 360 + spec.measures.length * 130); const height = Math.max(180, 100 + spec.rows.length * 35); const left = 180; const right = width - 180;
  const x = (col: number) => spec.measures.length <= 1 ? (left + right) / 2 : left + (right - left) * col / (spec.measures.length - 1);
  const y = (rank: number) => 55 + (rank - 1) * 35;
  return <div style={{ overflowX: "auto", color: tokens.ink, fontVariantNumeric: "tabular-nums" }}><svg viewBox={`0 0 ${width} ${height}`} style={{ display: "block", width: "100%", minWidth: width }} role="img" aria-label="各基准模型排名变化">
    {spec.measures.map((measure, col) => <g key={`${measure.label}-${col}`}><line x1={x(col)} x2={x(col)} y1={42} y2={height - 20} stroke={tokens.grid} strokeDasharray={tokens.gridDash} /><text x={x(col)} y={22} textAnchor="middle" fill={tokens.muted} fontSize={11.5}>{measure.label}</text></g>)}
    {spec.rows.map((row, index) => { const points = ranks.map((column, col) => ({ col, ...column.find(item => item.index === index) })); const color = (rowColors?.[index] ?? modelBrand(row).color); const opacity = focus === null || !spec.rows[focus] || focus === index ? 1 : 0.14; return <g key={`${row.provider}-${row.name}-${index}`} opacity={opacity} onMouseEnter={() => setFocus(index)} onMouseLeave={() => setFocus(null)} onClick={() => setFocus(focus === index ? null : index)} style={{ cursor: "pointer" }}>
      {points.slice(1).map((point, i) => point.slot !== undefined && points[i].slot !== undefined ? <line key={`line-${i}`} x1={x(i)} y1={y(points[i].slot)} x2={x(point.col)} y2={y(point.slot)} stroke={color} strokeWidth={2} /> : null)}
      {points.map(point => point.slot !== undefined && <g key={`point-${point.col}`}><circle cx={x(point.col)} cy={y(point.slot)} r={12} fill={tokens.surface} stroke={color} strokeWidth={2} /><text x={x(point.col)} y={y(point.slot) + 4} textAnchor="middle" fill={tokens.ink} fontSize={10}>#{point.rank}</text></g>)}
      {points[0]?.slot !== undefined && <foreignObject x={0} y={y(points[0].slot) - 13} width={left - 16} height={26}><div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 5, color: tokens.ink, fontSize: 11, whiteSpace: "nowrap", overflow: "hidden" }}><ProviderMark provider={row.provider} modelName={row.name} size={18} />{row.name}</div></foreignObject>}
      {points.at(-1)?.slot !== undefined && <foreignObject x={right + 16} y={y(points.at(-1)!.slot as number) - 13} width={width - right - 16} height={26}><div style={{ display: "flex", alignItems: "center", gap: 5, color: tokens.ink, fontSize: 11, whiteSpace: "nowrap", overflow: "hidden" }}><ProviderMark provider={row.provider} modelName={row.name} size={18} />{row.name}</div></foreignObject>}
    </g>; })}</svg></div>;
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
  return <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}><label data-export-exclude="true" style={{ display: "block", marginBottom: 14 }}>Baseline / 对照模型 <select id="studio-matrix-baseline" value={baselineIndex} onChange={event => setBaselineIndex(Number(event.target.value))} style={{ ...controlStyle(tokens), marginLeft: 8, padding: 6 }}>{spec.rows.map((row, index) => <option key={`${row.provider}-${row.name}-${index}`} value={index}>{row.name}</option>)}</select></label><p>对照模型：<strong>{baseline.name}</strong> · 正值表示更优</p><div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", width: "100%", minWidth: 600, textAlign: "left", fontVariantNumeric: "tabular-nums" }}><thead><tr><th>模型</th>{spec.measures.map((measure, col) => <th key={`${measure.label}-${col}`} style={{ padding: 10 }}>{measure.label}</th>)}<th>胜出项数 (Win / Tie / Loss)</th></tr></thead><tbody>{spec.rows.map((row, index) => { if (index === baselineIndex) return null; const values = deltas[index]; const win = values.filter(value => value !== null && value > 0).length; const tie = values.filter(value => value === 0).length; const loss = values.filter(value => value !== null && value < 0).length; return <tr key={`${row.provider}-${row.name}-${index}`} style={{ borderTop: `1px solid ${tokens.border}` }}><th style={{ padding: 10, borderInlineStart: `4px solid ${rowColors?.[index] ?? modelBrand(row).color}` }}><span style={{ display: "flex", gap: 6, alignItems: "center" }}><ProviderMark provider={row.provider} modelName={row.name} size={20} />{row.name}</span></th>{values.map((value, col) => { const color = value === null || value === 0 ? (tokens.inkSecondary) : value > 0 ? (tokens.positive) : (tokens.negative); return <td key={col} style={{ padding: 10, minWidth: 125 }}><span style={{ color, fontWeight: 700, borderRadius: 999, background: value === null || value === 0 ? "transparent" : value > 0 ? tokens.positiveBg : tokens.negativeBg, padding: "3px 6px" }} title={value === null ? "缺少数据" : value.toString()}>{value === null ? "—" : `${value > 0 ? "+" : ""}${formatValue(value, spec.measures[col].format === "date" ? "number" : spec.measures[col].format)}`}</span><div style={{ position: "relative", height: 6, marginTop: 7, background: tokens.subtleSurface }}><span style={{ position: "absolute", left: "50%", height: "100%", borderLeft: `1px solid ${tokens.baseline}` }} />{value !== null && maxima[col] > 0 && <span style={{ position: "absolute", left: value < 0 ? `${50 - Math.abs(value) / maxima[col] * 50}%` : "50%", width: `${Math.abs(value) / maxima[col] * 50}%`, height: "100%", background: color, borderRadius: value < 0 ? `${tokens.barRadius}px 0 0 ${tokens.barRadius}px` : `0 ${tokens.barRadius}px ${tokens.barRadius}px 0` }} />}</div></td>; })}<td style={{ padding: 10 }}>{win} / {tie} / {loss}</td></tr>; })}</tbody></table></div></div>;
}

function modelOrder(spec: MetricChartSpec, protagonist: number | null): number[] {
  const indices = spec.rows.map((_, index) => index);
  return protagonist !== null && spec.rows[protagonist]
    ? [protagonist, ...indices.filter(index => index !== protagonist)]
    : indices;
}

function ModelLegend({ spec, rowColors, protagonistIndex, comparisonIndex, order, dark, numbered }: ComparisonProps & { order: readonly number[]; numbered?: boolean }) {
  const tokens = chartSurfaceTokens(dark);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 12, marginTop: 4, borderBottom: `1px solid ${tokens.border}` }}>
      {order.map(index => {
        const role = index === protagonistIndex ? "★ 主角" : index === comparisonIndex ? "对照" : null;
        return (
          <span key={index} data-legend-row={index} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12 }}>
            {numbered && <small style={{ color: tokens.muted }}>#{index + 1}</small>}
            <i style={{ width: 9, height: 9, borderRadius: "50%", background: rowColors[index] }} />
            <ProviderMark provider={spec.rows[index].provider} modelName={spec.rows[index].name} size={16} />
            {spec.rows[index].name}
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
  const slot = 36;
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
                  <foreignObject x={-8} y={baseline + 6} width={16} height={16}><ProviderMark provider={row.provider} modelName={row.name} size={16} /></foreignObject>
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
  onPosterSettingsChange: (patch: Partial<MatrixPosterSettings>) => void;
  participation: MatrixParticipation;
  onMetricParticipationChange: (metric: number, rows: readonly number[] | null) => Promise<boolean>;
  onMetricScoreChange: (metric: number, row: number, score: number | null) => Promise<boolean>;
  onAddMetricParticipant: (metric: number, participant: NewMatrixParticipant) => Promise<boolean>;
}

function PosterVerticalBars({ spec, dark, rowColors, protagonistIndex, comparisonIndex, col, order, range, overview, numbered, posterSettings }: ComparisonProps & {
  col: number;
  order: readonly number[];
  range: { min: number; max: number };
  overview: boolean;
  numbered?: boolean;
  posterSettings: MatrixPosterSettings;
}) {
  const tokens = chartSurfaceTokens(dark);
  const measure = spec.measures[col];
  const { min, max } = range;
  const { showTopLogos, showBottomLogos } = posterSettings;
  const capacity = posterBandSize(posterSettings.columns) * (overview ? posterSettings.columns : 1);
  const plotHeight = order.length > capacity ? 120 : overview ? 212 : 150;
  const logoSize = 17;
  const step = plotHeight / (max - min || 1);
  const plotTop = showTopLogos && max * step < logoSize + 8 ? 53 : 27;
  const baseline = -min * step;

  return <PosterBarBands order={order} capacity={capacity} baselineY={plotTop + plotHeight - baseline} baselineColor={tokens.baseline}
    renderBar={index => {
      const row = spec.rows[index];
      const value = row.values[col] ?? null;
      const color = rowColors[index];
      const endpoint = value === null ? baseline : (value - min) * step;
      const bottom = Math.min(baseline, endpoint);
      const top = Math.max(baseline, endpoint);
      const height = top - bottom;
      const drawLogo = showTopLogos && value !== null;
      const logoInside = height >= logoSize + 8;
      const logoBottom = logoInside ? top - logoSize - 4 : top + 5;
      const scoreBottom = drawLogo && !logoInside ? logoBottom + logoSize + 4 : top + 5;
      const label = nativeValue(value, measure);
      const highlighted = index === protagonistIndex || index === comparisonIndex;
      return <div key={index} data-poster-model={row.name} style={{ minWidth: 0, textAlign: "center" }}>
        <div title={`${row.name} · ${label}`} style={{ position: "relative", height: plotTop + plotHeight, fontSize: 11 }}>
          {height > 0 && <span aria-hidden="true" style={{ position: "absolute", bottom, left: "50%", width: "82%", maxWidth: overview ? 60 : 36, height,
            transform: "translateX(-50%)", background: color, borderRadius: value !== null && value < 0 ? `0 0 ${tokens.barRadius}px ${tokens.barRadius}px` : `${tokens.barRadius}px ${tokens.barRadius}px 0 0`,
            boxShadow: dark ? `inset 0 0 0 1px ${tokens.muted}` : undefined }} />}
          {value === 0 && <span aria-hidden="true" style={{ position: "absolute", bottom: baseline - 2, left: "50%", width: 5, height: 5, borderRadius: "50%", transform: "translateX(-50%)", background: color }} />}
          <span data-poster-score style={{ position: "absolute", left: 0, right: 0, bottom: scoreBottom,
            fontWeight: highlighted ? 750 : 600, lineHeight: 1.08, overflowWrap: "anywhere", color: value === null ? tokens.muted : tokens.ink }}>{label}</span>
          {drawLogo && <span data-poster-top-logo style={{ position: "absolute", bottom: logoBottom, left: "50%", transform: "translateX(-50%)",
            background: "#ffffff", borderRadius: 4, color: "#222222", boxShadow: "0 0 0 1px rgba(0,0,0,.12)" }}>
            <ProviderMark provider={row.provider} modelName={row.name} size={logoSize} />
          </span>}
        </div>
        {(showBottomLogos || numbered || posterSettings.showModelNames) && <div style={{ paddingTop: 5, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, color: tokens.inkSecondary, overflowWrap: "anywhere", fontSize: 10, lineHeight: 1.25 }}>
          {showBottomLogos && <span data-poster-bottom-logo><ProviderMark provider={row.provider} modelName={row.name} size={15} /></span>}
          {posterSettings.showModelNames && <span data-poster-model-name>{row.name}</span>}
          {numbered && <span data-poster-number title={row.name}>#{index + 1}</span>}
        </div>}
      </div>;
    }} />;
}

export function MatrixMultiPanelPosterView(props: PosterProps) {
  const { spec, dark, rowColors, protagonistIndex, comparisonIndex, participation, posterSettings,
    onPosterSettingsChange: updateSettings, onMetricParticipationChange, onAddMetricParticipant, onMetricScoreChange } = props;
  const tokens = chartSurfaceTokens(dark);
  const [editingMetric, setEditingMetric] = useState<number | null>(null);
  const order = modelOrder(spec, protagonistIndex);
  const { facetBy, columns, orientation, overviewMetricIndex, showTopLogos, showBottomLogos } = posterSettings;
  const vertical = orientation === "vertical";
  const measures = spec.measures.map((measure, col) => ({ measure, col }));
  const overviewOptions = measures.filter(({ measure }) => isPosterMetric(measure));
  const selectedOverview = overviewOptions.find(({ col }) => col === overviewMetricIndex);
  const overview = facetBy === "benchmark" ? selectedOverview?.col ?? null : null;
  const suggestedOverview = overviewOptions.find(({ measure }) => /^(overall|总览|总分|综合评分|综合得分)$/i.test(measure.label.trim())) ?? overviewOptions[0];
  const benchmarkPanels = measures.map(panel => {
    const selected = participation[panel.col];
    if (selected === undefined) return { ...panel, members: order };
    const selectedRows = new Set(selected);
    return { ...panel, members: order.filter(index => selectedRows.has(index)) };
  });
  const detailPanels = benchmarkPanels.filter(({ col }) => col !== overview);
  const panels = overview === null ? detailPanels : [benchmarkPanels[overview], ...detailPanels];
  const visibleParticipants = new Set<number>();
  for (const { members } of panels) {
    for (const index of members) visibleParticipants.add(index);
  }
  const visibleOrder = order.filter(index => visibleParticipants.has(index));
  const gridCount = Math.max(1, Math.min(columns, facetBy === "model" ? order.length : detailPanels.length));
  const bandSize = posterBandSize(columns);
  const numbered = facetBy === "benchmark" && vertical && !posterSettings.showModelNames
    && (panels.some(({ col }) => participation[col] !== undefined) || visibleOrder.length > bandSize);
  const widestPanel = Math.max(0, ...detailPanels.map(({ members }) => members.length));
  const barCorners = vertical ? `${tokens.barRadius}px ${tokens.barRadius}px 0 0` : `0 ${tokens.barRadius}px ${tokens.barRadius}px 0`;
  const panelWidth = facetBy === "model"
    ? (vertical ? Math.max(240, spec.measures.length * 76 + 24) : 290)
    : (vertical ? Math.max(214, Math.min(widestPanel, bandSize) * (columns === 4 ? 43 : 58) + 24) : 290);
  const normalizedCols = spec.measures.map((measure, col) => normalizeColumn(spec.rows, col, measure.better));
  const ranksByCol = spec.measures.map((measure, col) => {
    const valid = [...new Set(spec.rows.flatMap(row => row.values[col] == null ? [] : [row.values[col]]))];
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
          <label>跨行总览 <select id="studio-matrix-poster-overview" style={controlStyle(tokens)} value={overview ?? ""}
            onChange={event => updateSettings({ overviewMetricIndex: event.target.value === "" ? null : Number(event.target.value) })}>
            <option value="">无</option>
            {overviewOptions.map(({ measure, col }) => <option key={col} value={col}>{measure.label}</option>)}
          </select></label>
          {vertical && <>
            <label><input id="studio-matrix-poster-top-logos" type="checkbox" checked={showTopLogos}
              onChange={event => updateSettings({ showTopLogos: event.target.checked })} /> 柱顶 Logo</label>
            <label><input id="studio-matrix-poster-bottom-logos" type="checkbox" checked={showBottomLogos}
              onChange={event => updateSettings({ showBottomLogos: event.target.checked })} /> 柱底 Logo</label>
            <label><input id="studio-matrix-poster-model-names" type="checkbox" checked={posterSettings.showModelNames}
              onChange={event => updateSettings({ showModelNames: event.target.checked })} /> 柱底模型名</label>
          </>}
        </>}
      </div>
      {facetBy === "benchmark" && visibleOrder.length > 0 && <ModelLegend {...props} order={visibleOrder} numbered={numbered} />}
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
                    <ProviderMark provider={row.provider} modelName={row.name} size={18} />
                    <span>{row.name}</span>
                  </span>
                  <span style={{ fontSize: 11, color: tokens.muted }}>{isHero ? "★ 主角" : rowIndex === comparisonIndex ? "对照" : row.provider}</span>
                </div>
                <div style={{ display: "grid", gap: 8, gridTemplateColumns: vertical ? `repeat(${spec.measures.length}, minmax(0, 1fr))` : "1fr" }}>
                  {spec.measures.map((measure, col) => {
                    const value = row.values[col] ?? null;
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
                    const amount = <strong>{nativeValue(value, measure)} <small style={{ fontWeight: 500, opacity: 0.72 }}>{rankTag}</small></strong>;
                    return (
                      <div key={col} style={{ fontSize: 11, textAlign: vertical ? "center" : "left" }}>
                        {vertical ? <><div style={{ marginBottom: 4 }}>{amount}</div>{bar}<div>{measure.label}</div></>
                          : <><div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 6 }}><span>{measure.label}</span>{amount}</div>{bar}</>}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          }) : panels.map(({ measure, col, members }) => {
            const values = members.flatMap(index => spec.rows[index].values[col] == null ? [] : [spec.rows[index].values[col]]);
            const { min, max } = values.reduce((range, value) => ({ min: Math.min(range.min, value), max: Math.max(range.max, value) }), { min: 0, max: 0 });
            const span = max - min || 1;
            const zero = -min / span * 100;
            return (
              <section key={col} data-poster-metric={col} data-poster-overview={col === overview ? "true" : undefined}
                style={{ gridColumn: col === overview ? "1 / -1" : undefined, border: `1px solid ${tokens.border}`, borderRadius: 8, padding: 12 }}>
                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                  <h3 style={{ margin: 0, fontSize: col === overview ? 18 : 15 }}>{measure.label}</h3>
                  <button id={`studio-matrix-poster-participants-${col}`} type="button" data-export-exclude="true"
                    aria-haspopup="dialog" aria-label={`${measure.label} 参评对象，${members.length} 项`}
                    style={{ ...controlStyle(tokens), padding: "2px 7px", cursor: "pointer" }} onClick={() => setEditingMetric(col)}>
                    参评对象 · {members.length} 项
                  </button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: 11, margin: "6px 0 14px" }}>
                  <span style={{ background: tokens.subtleSurface, padding: "2px 6px", borderRadius: 4 }}>{measure.better === "higher" ? "↑ 越高越好" : "↓ 越低越好"}</span>
                  {members.length > 0 && <span>{values.length ? `${nativeValue(min, measure)} – ${nativeValue(max, measure)}` : "暂无分数"}</span>}
                </div>
                {members.length === 0 ? <p data-poster-empty-roster style={{ margin: 0, fontSize: 12, color: tokens.muted }}>暂无参评对象</p>
                  : vertical ? <PosterVerticalBars {...props} col={col} order={members} numbered={numbered}
                    range={{ min, max }} overview={col === overview} /> :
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
                      <ProviderMark provider={row.provider} modelName={row.name} size={15} />{row.name}
                    </span>;
                    const amount = <strong data-poster-score>{nativeValue(value, measure)}</strong>;
                    return <div key={index} data-poster-model={row.name} style={{ fontSize: 11 }}>
                      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 6 }}>{identity}{amount}</div>{bar}
                    </div>;
                  })}
                </div>}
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
