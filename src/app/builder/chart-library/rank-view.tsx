import { FigureColumnGroups, FigureGroupedColumns } from "../figure-column-groups";
import { FrameTable, FrameTableFitPreview, FrameTableFreezePreview, FrameTableResizePreview, FigureColumnGrip, useChartChoice, useStylePreview } from "./chart-preview";
import { figureDecimalTail, figureColumnVisualOrder, figureHeaderUnit, figureEmphasisForRows, galleryFigureTableRowKey, figureRankColumnKey, figureRankColumnOptions, figureVisibleColumnIndices, type FigureRankColumn, type FigureRankTint, type FigureRowEmphasis, type FigureTable, type FigureTableDecoration, type FigureTypeScale } from "../../../shared/figure-frame";
import type { FigureStyle } from "../../../shared/figure-style";
import { figureDecimalLabel, figureNumberAlign, figureNumericMinWidth, figureRowEmphasisData, figureTableDecorationData, figureTableDecorationStyle, figureTypeStyle } from "../figure-frame-render";
import { figureInk } from "../figure-paint";
import { markEdge } from "./metric-paint";
import { useContext, useState, type CSSProperties } from "react";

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
import paper from "../figure-frame-layout.module.css";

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

// Percent inputs are already in percentage points; rounding must not multiply them.
const displayPrecision = Array.from({ length: 9 }, (_, digits) => new Intl.NumberFormat("en-US", {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
}));
function rankDisplay(value: number, format: MetricChartSpec["measures"][number]["format"], digits?: number) {
  if (digits === undefined || format === "date") return formatValue(value, format);
  const number = displayPrecision[digits].format(value);
  return format === "percent" ? number + "%" : format === "usd" ? "$" + number : number;
}

function rankBackground(rank: number | undefined, count: number, tint?: FigureRankTint) {
  const offset = rank === undefined ? 0 : 1 - (rank - 1) / Math.max(1, count - 1);
  if (!tint) return `rgba(105, 71, 149, ${rank === undefined ? 0 : 0.06 + 0.22 * offset})`;
  if (rank === undefined || tint.mode === "off" || (tint.mode === "top" && rank > 3)) return "transparent";
  const components = [1, 3, 5].map(index => parseInt(tint.color.slice(index, index + 2), 16)).join(", ");
  // Keep type legible on light and dark paper even for very bright colors.
  return `rgba(${components}, ${tint.mode === "top" ? 0.17 : (0.04 + 0.13 * offset).toFixed(3)})`;
}

function RankTable({ spec, ranks, rowColors, figureStyle, density, formats, tint, decoration, rowEmphasis, columnOrder, typeScale }: { typeScale?: FigureTypeScale; columnOrder?: readonly string[]; tint?: FigureRankTint; density?: FigureTable; formats?: FigureRankColumn[]; decoration?: FigureTableDecoration; rowEmphasis?: FigureRowEmphasis[]; figureStyle?: FigureStyle; spec: MetricChartSpec; rowColors: readonly string[]; ranks: Map<number, Rank>[] }) {
  const [order, setOrder] = useChartChoice("order", 0);
  const sample = useStylePreview();
  const freezeFirst = useContext(FrameTableFreezePreview) && sample;
  const resizing = Boolean(useContext(FrameTableResizePreview)) && sample;
  // Match the table's minimum geometry: model column, metric button plus cell
  // padding, border spacing (including both edges), and the two outer margins.
  const pad = density?.paddingX ?? 8;
  const cellGap = density?.gap ?? 3;
  const keys = spec.measures.map(figureRankColumnKey);
  const options = figureRankColumnOptions(keys, formats);
  const included = new Set(figureVisibleColumnIndices(options));
  const visible = figureColumnVisualOrder(keys, columnOrder).filter(index => included.has(index));
  const effectiveOrder = visible.includes(order) ? order : visible[0] ?? 0;
  const tailWidths = new Map(visible.flatMap(index => {
    const prefs = options[index], measure = spec.measures[index];
    if (prefs?.align !== "decimal" || prefs.content === "rank" || measure.format === "date") return [];
    const numericLabels = spec.rows.flatMap(row => row.values[index] === null ? [] : [rankDisplay(row.values[index], measure.format, prefs.digits)]);
    return [[index, figureDecimalTail(numericLabels)] as const];
  }));
  const rowKeys = spec.rows.map(galleryFigureTableRowKey);
  const marks = figureEmphasisForRows(rowKeys, rowEmphasis);
  const columns = visible.length;
  const customWidth = visible.some(index => options[index]?.width !== undefined);
  const modelWidth = freezeFirst ? 124 : 150;
  const minima = visible.map((index, position) => {
    const config = options[index];
    const measure = spec.measures[index];
    const values = config?.content !== "rank" ? spec.rows.flatMap(row => row.values[index] === null ? [] :
      [rankDisplay(row.values[index], measure.format, config?.digits)]) : [];
    const fonts = typeScale?.value?.size ?? density?.fontSize ?? 12;
    const columnRule = position < columns - 1 && (decoration?.rules === "columns" || decoration?.rules === "both")
      ? decoration.weight ?? 1 : 0;
    return Math.max(60 + 2 * pad, figureNumericMinWidth(values, fonts, pad, tailWidths.get(index))) + columnRule;
  });
  const widths = visible.map((index, position) => Math.max(minima[position], options[index]?.width ?? 0));
  const tableWidth = modelWidth + widths.reduce((sum, width) => sum + width, 0) + cellGap * (columns + 2);
  const tableMinWidth = Math.max(595, tableWidth) + 28;
  // Keep authored widths exact. Share extra space with the model column
  // and the remaining automatic columns without shrinking their minima.
  const flexible = 1 + visible.filter(index => options[index]?.width === undefined).length;
  const leafWidths = customWidth && !freezeFirst && !resizing
    ? widths.map((width, i) => options[visible[i]]?.width === undefined
      ? `calc(${width}px + (100% - ${tableWidth}px) / ${flexible})` : width)
    : widths;
  const type = { header: figureTypeStyle(typeScale, "header"), model: figureTypeStyle(typeScale, "model"),
    rank: figureTypeStyle(typeScale, "rank"), value: figureTypeStyle(typeScale, "value") };
  const vars = {
    ...figureTableDecorationStyle(decoration),
    ...(density ? {
    "--table-row": density.rowHeight + "px", "--table-header": density.headerHeight + "px",
    "--table-font": density.fontSize + "px", "--table-line": density.lineHeight + "px",
    "--table-pad-y": density.paddingY + "px", "--table-pad-x": pad + "px",
    "--table-gap": cellGap + "px", "--table-rank-gap": density.rankGap + "px",
    } : {}),
  } as CSSProperties;
  return (
    <div className={styles.scrollChart} data-frame-plot-min-width={tableMinWidth} data-editor-freeze-first={freezeFirst || undefined}
      tabIndex={freezeFirst || resizing ? 0 : undefined} role={freezeFirst || resizing ? "region" : undefined}
      aria-label={freezeFirst ? "冻结模型列后的横向表格" : resizing ? "可拖列边的横向表格" : undefined}>
      <p className={styles.rankReaderNote} data-frame-role="sort">
        排序：{spec.measures[effectiveOrder]?.label} · {spec.measures[effectiveOrder]?.better === "lower" ? "越低越好" : "越高越好"}；并列同名次，— 为缺测。
      </p>
      <table data-rank-table="" className={styles.matrix + (decoration || marks.size ? " " + paper.tableDecoration : "")} {...figureTableDecorationData(decoration)} style={freezeFirst || resizing ? { ...vars, tableLayout: "fixed", width: tableWidth, minWidth: tableWidth } : customWidth ? { ...vars, tableLayout: "fixed", minWidth: tableWidth } : vars} data-authored-density={density?.density} data-rank-tint={tint?.mode} aria-label="各能力指数的排名和分数">
        {visible.some(i => options[i]?.headerGroup)
          ? <FigureGroupedColumns columns={visible.map(i => options[i])}
            widths={freezeFirst || resizing || customWidth ? leafWidths : undefined}
            headWidth={freezeFirst || resizing ? modelWidth : undefined} />
          : (freezeFirst || resizing || customWidth) && <colgroup><col style={{ width: freezeFirst || resizing ? modelWidth : undefined }} />{leafWidths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>}
        <thead>
          <FigureColumnGroups columns={visible.map(index => options[index])} style={type.header} />
          <tr>
            <th scope="col" style={type.header} data-figure-type={type.header ? "header" : undefined}>模型</th>
            {visible.map((index, position) => {
              const measure = spec.measures[index];
              const alias = options[index]?.alias;
              const label = alias ?? measure.label;
              const units = figureHeaderUnit(label, options[index]?.showUnit ? measure.unit : undefined);
              const text = <><span data-rank-fit-text>{label}</span>{units && <small data-rank-fit-text className={styles.rankColumnUnit}>（{units}）</small>}</>;
              const accessible = alias ? `${alias}（原指标：${measure.label}）` : label;
              return <th key={index} data-rank-fit-min={sample ? minima[position] : undefined} style={{ ...type.header, ...(resizing ? { position: "relative" } : {}), textAlign: figureNumberAlign(options[index]?.align), verticalAlign: options[index]?.vertical }} data-figure-type={type.header ? "header" : undefined} data-rank-fit-key={sample ? figureRankColumnKey(measure) : undefined} scope="col" title={measure.label}>
                {sample ? text : <button title={measure.label}
                  aria-label={alias || units ? accessible + (units ? `，单位：${units}` : "") : undefined} aria-pressed={effectiveOrder === index} style={type.header}
                  onClick={() => setOrder(index)} data-testid={`matrix-metric-${index}`}>{text}</button>}
                {resizing && <FigureColumnGrip column={keys[index]} label={measure.label} width={widths[position]} />}
              </th>;
            })}
          </tr>
        </thead>
        <tbody>
          {orderedBy(ranks[effectiveOrder], spec.rows.length).map((index) => {
            const row = spec.rows[index];
            const edge = markEdge(figureStyle, rowColors[index]);
            return (
              <tr key={index} {...figureRowEmphasisData(marks.get(rowKeys[index]))}>
                <th scope="row" style={type.model} data-figure-type={type.model ? "model" : undefined}><ModelAttributionMark model={row} size={density?.logo ?? 20} /><span style={{ color: rowColors[index], WebkitTextStroke: edge && `1px ${edge}` }}>●</span> {row.name}</th>
                {visible.map(column => {
                  const value = row.values[column];
                  const rank = ranks[column].get(index)?.rank;
                  const prefs = options[column];
                  return <td key={column} data-rank-fit-key={sample ? figureRankColumnKey(spec.measures[column]) : undefined} style={{ backgroundColor: rankBackground(rank, ranks[column].size, tint), textAlign: figureNumberAlign(prefs?.align), verticalAlign: prefs?.vertical }}>{value === null ? "—" : <>
                    {prefs?.content !== "score" && <b data-figure-numeric-token="" style={type.rank} data-figure-type={type.rank ? "rank" : undefined}>#{rank}</b>}
                    {prefs?.content !== "rank" && <span data-rank-fit-value="" data-figure-numeric-token="" style={type.value} data-figure-type={type.value ? "value" : undefined}>{figureDecimalLabel(rankDisplay(value, spec.measures[column].format, prefs?.digits), tailWidths.get(column))}</span>}
                  </>}</td>;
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
  const plotMinWidth = Math.max(720, 366 + (spec.measures.length - 1) * 93) + extraMarkSpace * 2;
  const { ref, width } = usePlotWidth(plotMinWidth);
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
      <div className={styles.scrollChart} ref={ref} data-frame-plot-min-width={plotMinWidth}>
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
  const paper = useContext(FrameTable);
  const fits = useContext(FrameTableFitPreview);
  const density = paper?.table;
  const [view, setMode] = useChartChoice("mode", density || paper?.tableType || paper?.rankColumns?.length || paper?.rankOrder || paper?.rankTint || paper?.tableDecoration || paper?.rowEmphasis ? "table" : "lines");
  const sample = useStylePreview();
  const mode = sample && (fits || density || paper?.tableType || paper?.rankColumns?.length || paper?.rankOrder || paper?.rankTint || paper?.tableDecoration || paper?.rowEmphasis) ? "table" : view;
  const ranks = ranksFor(spec);
  return (
    <>
      {!sample && <div data-export-exclude="true" data-frame-control="true" className={styles.viewChoices} aria-label="能力排名显示方式">
        <button id="rank-lines-view" aria-pressed={mode === "lines"} onClick={() => setMode("lines")}>排名连线</button>
        <button id="rank-table-view" aria-pressed={mode === "table"} onClick={() => setMode("table")}>数值表</button>
      </div>}
      {mode === "lines" ? <RankLines figureStyle={figureStyle} spec={spec} ranks={ranks} rowColors={rowColors} /> : <RankTable typeScale={paper?.tableType} columnOrder={paper?.rankOrder} tint={paper?.rankTint} decoration={paper?.tableDecoration} rowEmphasis={paper?.rowEmphasis} formats={paper?.rankColumns} density={density} spec={spec} ranks={ranks} rowColors={rowColors} figureStyle={figureStyle} />}
    </>
  );
}
