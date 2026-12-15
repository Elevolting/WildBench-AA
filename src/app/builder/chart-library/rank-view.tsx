import { useChartChoice, useStylePreview } from "./chart-preview";
import type { FigureStyle } from "../../../shared/figure-style";
import { figureInk } from "../figure-paint";
import { markEdge } from "./metric-paint";
import { useState } from "react";

import { wrapModelLabel } from "../model-axis-tick";
import { matrixRowLabels } from "../matrix-row-labels";
import { chartTheme } from "../chart-theme";
import { ChartReadout } from "../chart-tooltip";
import { ModelAttributionMark, visibleBasePublishers } from "../model-attribution-mark";
import { SvgModelAttribution, svgAttributionWidth } from "../svg-model-attribution";
import { formatValue, type MetricChartSpec } from "./chart-spec";
import { modelSeriesStyle } from "./series-identity";
import { usePlotWidth } from "./use-plot-width";
import styles from "./library.module.css";

interface Rank {
  rank: number;
  offset: number;
  tied: number;
}

function ranksFor(spec: MetricChartSpec): Map<number, Rank>[] {
  return spec.measures.map((measure, column) => {
    const scored = spec.rows.flatMap((row, index) => {
      const value = row.values[column];
      return value === null ? [] : [{ index, value }];
    }).sort((a, b) => (measure.better === "higher" ? b.value - a.value : a.value - b.value));
    const ranks = new Map<number, Rank>();
    let start = 0;
    while (start < scored.length) {
      let end = start + 1;
      while (end < scored.length && scored[end].value === scored[start].value) end += 1;
      const count = end - start;
      for (let index = start; index < end; index += 1) {
        ranks.set(scored[index].index, {
          rank: start + 1,
          offset: count === 1 ? 0 : (index - start) / (count - 1) - 0.5,
          tied: count,
        });
      }
      start = end;
    }
    return ranks;
  });
}

function orderedBy(ranks: Map<number, Rank>, count: number): number[] {
  return Array.from({ length: count }, (_, i) => i).sort((a, b) =>
    (ranks.get(a)?.rank ?? Infinity) - (ranks.get(b)?.rank ?? Infinity),
  );
}

function RankTable({ spec, ranks, rowColors, figureStyle }: { figureStyle?: FigureStyle; spec: MetricChartSpec; rowColors: readonly string[]; ranks: Map<number, Rank>[] }) {
  const [order, setOrder] = useChartChoice("order", 0);
  const sample = useStylePreview();
  return (
    <div className={styles.scrollChart}>
      <table className={styles.matrix} aria-label="各能力指数的排名和分数">
        <thead>
          <tr>
            <th scope="col">模型</th>
            {spec.measures.map((measure, index) => <th key={index} scope="col">{sample ? measure.label : <button aria-pressed={order === index} onClick={() => setOrder(index)} data-testid={`matrix-metric-${index}`}>{measure.label}</button>}</th>)}
          </tr>
        </thead>
        <tbody>
          {orderedBy(ranks[order], spec.rows.length).map((index) => {
            const row = spec.rows[index];
            const edge = markEdge(figureStyle, rowColors[index]);
            return (
              <tr key={index}>
                <th scope="row"><ModelAttributionMark model={row} size={20} /><span style={{ color: rowColors[index], WebkitTextStroke: edge && `1px ${edge}` }}>●</span> {row.name}</th>
                {row.values.map((value, column) => {
                  const rank = ranks[column].get(index)?.rank;
                  const strength = rank === undefined ? 0 : 0.06 + 0.22 * (1 - (rank - 1) / Math.max(1, ranks[column].size - 1));
                  return <td key={column} style={{ backgroundColor: `rgba(105, 71, 149, ${strength})` }}>{value === null ? "—" : <><b>#{rank}</b><span>{formatValue(value, spec.measures[column].format)}</span></>}</td>;
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function shorten(label: string, limit: number) {
  return label.length > limit ? `${label.slice(0, limit - 1)}…` : label;
}

function RankLines({ spec, ranks, rowColors, figureStyle }: { figureStyle?: FigureStyle; spec: MetricChartSpec; rowColors: readonly string[]; ranks: Map<number, Rank>[] }) {
  const [active, setActive] = useState<number | null>(null);
  const basePublishers = spec.rows.map(visibleBasePublishers);
  const extraMarkSpace = Math.max(0, ...basePublishers.map(items => svgAttributionWidth(items.length, 12) - 12));
  const { ref, width } = usePlotWidth(Math.max(720, 366 + (spec.measures.length - 1) * 93) + extraMarkSpace * 2);
  const shown = orderedBy(ranks[0], spec.rows.length)
    .filter((index) => ranks.some((column) => column.has(index)));
  if (!shown.length) return <p className={styles.empty}>没有可绘制的排名。</p>;

  const names = matrixRowLabels(spec.rows).map(wrapModelLabel);
  const lineHeight = 13;
  const labelHeight = Math.max(...shown.map(index => names[index].length)) * lineHeight;
  const top = 46 + labelHeight / 2;
  const foot = 12 + labelHeight / 2;
  const height = Math.max(246, top + foot + (shown.length - 1) * Math.max(28, labelHeight + 6));
  const left = 178 + extraMarkSpace;
  const right = width - left;
  const bottom = height - foot;
  const maxRank = Math.max(2, ...ranks.flatMap((column) => shown.map((index) => column.get(index)?.rank ?? 0)));
  const y = (rank: number) => top + (rank - 1) / (maxRank - 1) * (bottom - top);
  const x = (column: number) => spec.measures.length === 1 ? (left + right) / 2 : left + column / (spec.measures.length - 1) * (right - left);
  const endpoints = [0, spec.measures.length - 1].map((column) =>
    new Map(shown.filter((index) => ranks[column].has(index))
      .sort((a, b) => (ranks[column].get(a)?.rank ?? 0) - (ranks[column].get(b)?.rank ?? 0))
      .map((index, order, group) => [index, top + order / Math.max(1, group.length - 1) * (bottom - top)])),
  );
  const gridRanks = [...new Set([1, ...ranks.flatMap((column) => shown.map((index) => column.get(index)?.rank ?? 1))])].sort((a, b) => a - b);
  const activeRow = active === null ? null : spec.rows[active];

  return (
    <>
      <div className={styles.scrollChart} ref={ref}>
        <div className={styles.rankPlot} style={{ minWidth: width }}>
          <svg data-testid="rank-lines" width="100%" height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="模型在各项能力中的名次">
            {spec.measures.map((measure, index) => (
              <text key={index} x={x(index)} y={25} textAnchor="middle" fontSize={12} fontWeight={650} fill="var(--ink)">
                <title>{measure.label}</title>{shorten(measure.label, 13)}
              </text>
            ))}
            {gridRanks.map((rank) => <line key={rank} x1={x(0)} x2={x(spec.measures.length - 1)} y1={y(rank)} y2={y(rank)} stroke="var(--line)" strokeDasharray={chartTheme.gridDash} />)}
            {shown.map((rowIndex) => {
              const row = spec.rows[rowIndex];
              const color = rowColors[rowIndex];
              const labelInk = figureStyle ? figureInk({ ...figureStyle, background: color }, "#ffffff") : "#fff";
              const edge = markEdge(figureStyle, color);
              const weight = active === rowIndex ? 2.8 : 1.5;
              const upstreams = basePublishers[rowIndex];
              const markWidth = svgAttributionWidth(upstreams.length, 12);
              const siblings = spec.rows.filter((item) => item.provider === row.provider).map((item) => item.name).sort();
              const { dash } = modelSeriesStyle(row.name, siblings);
              const knots = ranks.map((column, index) => {
                const entry = column.get(rowIndex);
                return entry ? {
                  x: x(index),
                  y: y(entry.rank), rank: entry.rank, radius: entry.rank <= 5 && entry.tied <= 4 ? 8 : 4,
                } : null;
              });
              const paths = knots.flatMap((next, index) => {
                const before = knots[index - 1];
                if (!before || !next) return [];
                const mid = (before.x + next.x) / 2;
                return [`M ${before.x},${before.y} C ${mid},${before.y} ${mid},${next.y} ${next.x},${next.y}`];
              });
              return (
                <g key={rowIndex} data-testid="rank-series" tabIndex={0} aria-label={row.name}
                  opacity={active !== null && active !== rowIndex ? 0.18 : 1}
                  onMouseEnter={() => setActive(rowIndex)} onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(rowIndex)} onBlur={() => setActive(null)}>
                  <title>{row.name}</title>
                  {paths.map((path, index) => <g key={index} fill="none">
                    <path d={path} stroke="transparent" strokeWidth={13} />
                    {edge && <path d={path} stroke="currentColor" color={edge} strokeDasharray={dash === "solid" ? undefined : dash} strokeWidth={weight + 1.8} />}
                    <path d={path} stroke={edge ? "currentColor" : color} color={edge && color} strokeDasharray={dash === "solid" ? undefined : dash} strokeWidth={weight} />
                  </g>)}
                  {knots.map((knot, index) => knot && (
                    <g key={index}>
                      <circle cx={knot.x} cy={knot.y} r={knot.radius} fill={edge ? "currentColor" : color} color={edge && color} stroke={edge ?? "var(--surface)"} strokeWidth={1} />
                      {knot.radius === 8 && <text x={knot.x} y={knot.y + 0.5} textAnchor="middle" dominantBaseline="central" fill={labelInk} fontSize={10} fontWeight={700} pointerEvents="none">{knot.rank}</text>}
                    </g>
                  ))}
                  {endpoints.map((endpoint, index) => {
                    const textY = endpoint.get(rowIndex);
                    const knot = knots[index === 0 ? 0 : knots.length - 1];
                    if (textY === undefined || !knot) return null;
                    const leftSide = index === 0;
                    const iconX = leftSide ? knot.x - 11 - markWidth : knot.x + 12;
                    const labelX = leftSide ? iconX - 5 : iconX + markWidth + 5;
                    return (
                      <g key={index}>
                        <line x1={leftSide ? knot.x - 6 : knot.x + 6} x2={leftSide ? iconX + markWidth : iconX} y1={knot.y} y2={textY} stroke={edge ?? color} strokeOpacity={0.5} />
                        <SvgModelAttribution model={row} upstreams={upstreams} x={iconX} y={textY - 6} size={12} publisherColor={color} />
                        <text x={labelX} y={textY} dominantBaseline="central" textAnchor={leftSide ? "end" : "start"}
                          fill="var(--ink)" fontSize={10.5} data-testid={`rank-endpoint-${rowIndex}-${index}`}>
                          {names[rowIndex].map((line, lineIndex, lines) => <tspan key={lineIndex} x={labelX}
                            y={textY + (lineIndex - (lines.length - 1) / 2) * lineHeight}>{line}</tspan>)}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </svg>
          {activeRow && active !== null && <div className={styles.rankTooltip}><ChartReadout name={activeRow.name} provider={activeRow.provider} note={null} values={spec.measures.map((item, index) => {
            const value = activeRow.values[index];
            return { label: item.label, value: value === null ? "—" : `#${ranks[index].get(active)?.rank} · ${formatValue(value, item.format)}` };
          })} /></div>}
        </div>
      </div>
    </>
  );
}

export function RankView({ spec, rowColors, figureStyle }: { figureStyle?: FigureStyle; spec: MetricChartSpec; rowColors: readonly string[] }) {
  const [mode, setMode] = useChartChoice("mode", "lines");
  const sample = useStylePreview();
  const ranks = ranksFor(spec);
  return (
    <>
      {!sample && <div className={styles.viewChoices} aria-label="能力排名显示方式">
        <button id="rank-lines-view" aria-pressed={mode === "lines"} onClick={() => setMode("lines")}>排名连线</button>
        <button id="rank-table-view" aria-pressed={mode === "table"} onClick={() => setMode("table")}>数值表</button>
      </div>}
      {mode === "lines" ? <RankLines figureStyle={figureStyle} spec={spec} ranks={ranks} rowColors={rowColors} /> : <RankTable spec={spec} ranks={ranks} rowColors={rowColors} figureStyle={figureStyle} />}
    </>
  );
}
