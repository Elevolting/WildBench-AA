import { galleryColumnRosterLabels } from "./gallery-column-roster";
import { galleryColumnEditorKey } from "../../../shared/charts/gallery-column-presentation";
import { useChartChoice, useLegendPosition, useStylePreview } from "./chart-preview";
import { useId, useState } from "react";
import motion from "../motion.module.css";
import {
  Bar, BarChart, CartesianGrid, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, Rectangle,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

import { figureHeaderUnit, nativeMatrixFigureUnit } from "../../../shared/figure-frame";
import { activeFigure, paints as uses } from "../../../shared/figure-style";
import { figureRows, figureInk } from "../figure-paint";
import { barOutline, metricKey, metricPalette, radarSeries } from "./metric-paint";
import { resolveModelColorList } from "../color-palette";
import { ChartReadout } from "../chart-tooltip";
import { chartSurfaceTokens, chartTheme } from "../chart-theme";
import { ModelAxisTick, modelAxisLayout, type AxisTickPosition } from "../model-axis-tick";
import { splitModelLabel } from "../model-label";
import { scoreAxis } from "../model-ranking";
import { ApiPattern, ScoreChart, type ColumnAxis } from "../score-chart";
import { CenteredSvgModelAttribution } from "../svg-model-attribution";
import { formatValue, type ChartMeasure, type MetricChartSpec, type MetricRow } from "./chart-spec";
import type { ChartAppearance } from "./chart-document";
import type { ChartLabel } from "../_leaderboards/ranking-chart-labels";
import { chartBarFill } from "./chart-bar-fill";
import { radarOutline, SeriesLegend } from "./series-legend";
import { RankView } from "./rank-view";
import { radarLabels } from "./radar-labels";
import styles from "./library.module.css";

export interface MetricAppearance {
  library?: {
    settings: ChartAppearance;
    update: (patch: Partial<ChartAppearance>) => void;
  };
  figureStyle?: ChartAppearance["figureStyle"];
  authoredRows?: readonly boolean[];
  onGalleryColumnActivate?: (id: string, trigger: Element, painted: string, metric: string) => void;
  galleryColumnView?: boolean;
  sourcePositions?: readonly number[];
  galleryRosterLabels?: readonly ChartLabel[];
  paletteMode?: "provider" | "distinct";
  labelPosition?: "auto" | "top" | "inside";
  dark?: boolean;
}

interface MetricProps extends MetricAppearance {
  spec: MetricChartSpec;
  rowColors: readonly string[];
}

function LogoColumns({ rows, index, measure, plotId, valueAxis, rowColors, labelPosition, dark, library, onGalleryColumnActivate, galleryColumnView, sourcePositions, galleryRosterLabels }: MetricAppearance & {
  rows: MetricRow[];
  rowColors: readonly string[];
  index: number;
  measure: ChartMeasure;
  plotId: string;
  valueAxis?: ColumnAxis;
}) {
  const rosterLabels = galleryRosterLabels ?? galleryColumnRosterLabels(rows, sourcePositions);
  const models = rows.flatMap((row, rowIndex) => {
    const score = row.values[index];
    const mark = galleryColumnView && row.galleryRowId && library?.settings.columnMarks?.find(item => item.id === row.galleryRowId);
    const edit = Boolean(onGalleryColumnActivate && galleryColumnView);
    const sourcePosition = sourcePositions?.[rowIndex] ?? rowIndex;
    return score === null ? [] : [{
      name: row.name, provider: row.provider, score, cost: null, publicApi: row.publicApi ?? null,
      galleryRosterLabel: rosterLabels[rowIndex],
      color: (mark && mark.color) || rowColors[rowIndex],
      ...(row.sourceObservation !== undefined && { sourceObservation: row.sourceObservation, rowId: `observation-${rowIndex}` }),
      ...(mark && mark.label ? { galleryLabel: mark.label } : {}),
      ...(edit ? { galleryTargetKey: galleryColumnEditorKey(row, sourcePosition) } : {}),
      ...(edit ? { galleryEditLabel: `编辑柱子：${row.name} · ${row.provider} · 原表第 ${sourcePosition + 1} 行 · ${formatValue(score, measure.format)}` } : {}),
    }];
  }).sort((a, b) => measure.better === "higher" ? b.score - a.score : a.score - b.score);
  if (!models.length) return <p className={styles.empty}>这一指标没有可绘制的值。</p>;
  return <ScoreChart styleOptions={{ labelPosition, dark, figureStyle: library?.settings.figureStyle }} models={models} metric={measure.label} selectedProvider={null} plotId={plotId} valueAxis={valueAxis} onActivateModel={galleryColumnView && onGalleryColumnActivate ? (id, trigger, paint) => onGalleryColumnActivate(id, trigger, paint, measure.label) : undefined} formatLabel={(value) => formatValue(value, measure.format)} />;
}

function ColumnView({ spec, ...appearance }: MetricProps) {
  const sample = useStylePreview();
  const [localSelection, setLocalSelection] = useState(0);
  const { library } = appearance;
  const selected = library
    ? Math.max(0, spec.measures.findIndex(item => item.label === library.settings.metricLabel))
    : localSelection;
  function setSelected(index: number) {
    if (library) library.update({ metricLabel: spec.measures[index].label });
    else setLocalSelection(index);
  }
  const measure = spec.measures[selected];
  return (
    <>
      {sample ? <p className={styles.inlineNote}>{measure.label} · {measure.better === "higher" ? "越高越好" : "越低越好"}</p> : <div className={styles.controls}>
        <label>
          指标
          <select id="library-metric-select" data-export-selected-label="true" value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
            {spec.measures.map((item, index) => <option key={index} value={index}>{item.label}</option>)}
          </select>
        </label>
        <span>{measure.better === "higher" ? "越高越好" : "越低越好"} · 显示全部有效项</span>
      </div>}
      {appearance.onGalleryColumnActivate && <p className={styles.inlineNote} data-export-exclude="true">点柱子可改颜色和显示标签，不改分数。</p>}
      <LogoColumns {...appearance} galleryColumnView rows={spec.rows} index={selected} measure={measure} plotId={sample ? "preview-column-plot" : "library-column-plot"} />
    </>
  );
}

function CategoryView({ spec, rowColors, labelPosition, dark, library }: MetricProps) {
  const sample = useStylePreview();
  const [highlight, setSelected] = useChartChoice("categoryHighlight", null);
  const position = useLegendPosition();
  const selected = position === "hidden" ? null : highlight;
  const measure = spec.measures[0];
  const groups = [...new Set(spec.rows.filter(row => row.values[0] !== null).map(row => row.group))];
  const categories = groups.map((label, index) => ({
    label, color: uses(library?.settings.figureStyle, "palette") ? rowColors[spec.rows.findIndex(row => row.group === label)] :
      ({ "美国": "#0B1E47", "中国": "#C00002", "法国": "#FC7000", "阿联酋": "#00A651" } as Record<string, string>)[label] ?? ["#243f68", "#c96d53", "#588571", "#7164a1"][index % 4],
  }));
  const models = spec.rows.flatMap((row, index) => {
    const value = row.values[0];
    if (value === null) return [];
    return [{ name: row.name, provider: row.provider, score: value, cost: null, publicApi: row.publicApi ?? null,
      color: rowColors[index], faded: selected !== null && selected !== row.group }];
  }).sort((a, b) => measure.better === "higher" ? b.score - a.score : a.score - b.score);
  if (!models.length) return <p className={styles.empty}>这一指标没有可绘制的值。</p>;
  return (
    <>
      {position === "top" && <SeriesLegend sample={sample} selected={selected} onSelect={setSelected} items={categories} />}
      <p className={styles.inlineNote}>全部入选项按分数混排{!sample && position !== "hidden" && <span data-frame-control="true"> · 点击国家图例可高亮对应模型</span>}</p>
      {models.some((model) => model.publicApi === false) && <p className={styles.textureKey}><span /> 无公开 API</p>}
      <ScoreChart styleOptions={{ labelPosition, dark, figureStyle: library?.settings.figureStyle }} models={models} metric={measure.label} selectedProvider={null} plotId={sample ? "preview-category-plot" : "library-category-plot"} layout="category" formatLabel={(value) => formatValue(value, measure.format)} />
      {position === "bottom" && <SeriesLegend sample={sample} selected={selected} onSelect={setSelected} items={categories} />}
    </>
  );
}

function BenchmarkTiles({ spec, ...appearance }: MetricProps) {
  const sample = useStylePreview();
  const samePercentage = spec.measures.every((measure) => measure.format === "percent") &&
    spec.rows.every((row) => row.values.every((value) => value === null || (value >= 0 && value <= 100)));
  const valueAxis = samePercentage ? { maximum: 100, ticks: [0, 25, 50, 75, 100] } : undefined;
  const observations = spec.rows.some(row => row.sourceObservation !== undefined);
  return (
    <>
    <p className={styles.inlineNote}>{samePercentage ? "各基准共用 0%–100% 比例尺" : "各基准按自身单位绘制"} · 各图独立排名{observations && " · 原点编号沿用观测序号"}</p>
    <div className={styles.tiles}>
      {spec.measures.map((measure, index) => {
        const unit = observations ? figureHeaderUnit(measure.label, nativeMatrixFigureUnit(measure)) : undefined;
        return <section key={index} className={styles.tile}>
          <h3>{measure.label}{unit && `（${unit}）`}<small>越{measure.better === "higher" ? "高" : "低"}越好</small></h3>
          <LogoColumns {...appearance} rows={spec.rows} index={index} measure={measure} plotId={`${sample ? "preview" : "library"}-multiple-${index}`} valueAxis={valueAxis} />
        </section>;
      })}
    </div>
    </>
  );
}

interface SegmentShape {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: MetricRow & { color: string; total: number | null; authored: boolean };
}

// Keep strokes inside the bar so they cannot imply a value at zero or a
// larger value for a tiny nonzero measurement.
function InsetBarEdge({ x, y, width, height, color, rounded = true }: {
  x: number; y: number; width: number; height: number; color: string; rounded?: boolean;
}) {
  const stroke = Math.min(2, Math.abs(height) / 3, width / 3);
  if (!(stroke > 0)) return null;
  const deltaY = Math.sign(height) * stroke;
  return <Rectangle x={x + stroke / 2} y={y + deltaY / 2} width={width - stroke} height={height - deltaY}
    radius={!rounded ? 0 : height < 0 ? [0, 0, stroke, stroke] : [stroke, stroke, 0, 0]} fill="none" stroke="currentColor" color={color} strokeWidth={stroke} />;
}

function segmentAxis(spec: MetricChartSpec, totals: (number | null)[]): { domain: [number, number]; ticks?: number[] } {
  if (spec.kind === "share") return { domain: [0, 100], ticks: [0, 25, 50, 75, 100] };
  const values = spec.rows.flatMap((row) => row.values.map((value) => value ?? 0));
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...(spec.kind === "stack" ? totals.filter((value): value is number => value !== null) : values));
  if (spec.kind === "group" && spec.measures[0].format === "percent" && min === 0 && max <= 100) {
    return { domain: [0, 100], ticks: [0, 20, 40, 60, 80, 100] };
  }
  const upper = max > 0 || min === 0 ? scoreAxis(max) : undefined;
  return { domain: [min < 0 ? -scoreAxis(-min).maximum : 0, upper?.maximum ?? 0], ticks: min === 0 ? upper?.ticks : undefined };
}

const benchmarkColors: Record<string, string> = {
  "FrontierCode-AA 2.0": "#2563EB",
  "Terminal-Bench 4.1": "#14B8A6",
  "SWE-Atlas-QnA-AA": "#F59E0B",
  "AutomationBench-AA": "#9E456D",
  "HLE-Diamond": "#755096",
};
const otherBenchmarkColors = ["#0E7490", "#8F6622", "#4D7C0F", "#4338CA", "#B45309", "#334155"];

function SegmentedColumns({ spec, rowColors, dark, library, figureStyle, authoredRows }: MetricProps) {
  const sample = useStylePreview();
  const [highlight, setSelected] = useChartChoice("measureHighlight", null);
  const position = useLegendPosition();
  const selected = position === "hidden" ? null : highlight;
  const texture = useId();
  const [localColor, setLocalColor] = useChartChoice("groupColor", "brand");
  const colorMode = library?.settings.groupColor ?? localColor;
  function setColorMode(groupColor: "brand" | "benchmark") {
    if (library) library.update({ groupColor });
    else setLocalColor(groupColor);
  }
  const percentage = spec.kind === "share";
  const stacked = spec.kind !== "group";
  const component = stacked && library?.settings.showRegisteredAxisUnits ? spec.measures[0] : undefined;
  const unit = percentage ? "percent" : spec.measures[0].format;
  const rows = spec.rows.map((row, index) => ({
    ...row,
    color: rowColors[index],
    authored: authoredRows?.[index] === true,
    total: row.values.some((value) => value === null) ? null : row.values.reduce<number>((sum, value) => sum + (value ?? 0), 0),
  }));
  const labels = modelAxisLayout(rows);
  const axisHeight = Math.max(115, labels.height);
  const right = Math.max(24, labels.right);
  const longestGroupLabel = stacked ? 0 : Math.max(0, ...rows.flatMap(row => row.values.map((value, index) =>
    value === null ? 0 : formatValue(value, spec.measures[index].format).length)));
  const groupPitch = Math.ceil(spec.measures.length * (Math.min(48, longestGroupLabel * 5.4 + 5) + 4) / 0.8);
  const minPlotWidth = Math.max(490, rows.length * Math.max(stacked ? 57 : Math.max(92, groupPitch), labels.pitch) + 80 + right);
  const style = library?.settings.figureStyle ?? figureStyle;
  const customRows = uses(style, "palette");
  const { surface, ink } = style ? { surface: style.background, ink: figureInk(style, style.text) } : chartSurfaceTokens(dark === true);
  const tones = spec.measures.map((_, index) => 0.39 + 0.61 * (index + 1) / spec.measures.length);
  const extraLabels = spec.measures.map(measure => measure.label).filter(label => !Object.hasOwn(benchmarkColors, label)).sort();
  const byMeasure = style && uses(style, "palette") && !stacked && colorMode === "benchmark"
    ? figureRows(style, spec.measures.map(item => item.label)).colors : undefined;
  const benchmarkColor = (label: string) => byMeasure?.get(label) ?? (Object.hasOwn(benchmarkColors, label)
    ? benchmarkColors[label] : otherBenchmarkColors[extraLabels.indexOf(label) % otherBenchmarkColors.length]);
  const legend = spec.measures.map((item, index) => ({
    label: item.label,
    swatchEdge: byMeasure ? barOutline(benchmarkColor(item.label), surface, ink) : undefined,
    color: stacked || colorMode === "brand" ? `color-mix(in srgb, var(--ink) ${tones[index] * 100}%, transparent)` : benchmarkColor(item.label),
  }));
  const readingOrder = position === "hidden" ? "指标" : "图例";
  const axis = segmentAxis(spec, rows.map((row) => row.total));
  const valueFor = (row: MetricRow & { total: number | null }, index: number) => {
    const value = row.values[index];
    if (stacked && row.total === null) return null;
    return percentage && value !== null ? (row.total !== null && row.total > 0 ? (value / row.total) * 100 : null) : value;
  };
  return (
    <>
      {!stacked && !sample && <div className={styles.controls} data-export-exclude="true"><label>柱色
        <select id="group-color-mode" value={colorMode} onChange={(event) => setColorMode(event.target.value as "brand" | "benchmark")}>
          <option value="brand">按模型配色</option><option value="benchmark">按基准</option>
        </select></label></div>}
      {position === "top" && <SeriesLegend sample={sample} selected={selected} onSelect={setSelected} items={legend} />}
      <p className={styles.inlineNote}>{stacked ? `柱色表示模型，成分按${readingOrder}顺序由浅到深。` : colorMode === "brand" ? `柱色表示模型；每组从左到右按${readingOrder}顺序由浅到深。` : "柱色表示基准；模型厂商由标志和名称识别。"}</p>
      {spec.source.includes("演示数据") && <p className={styles.inlineNote}>模拟数据 · 模型身份仅用于展示</p>}
      {component?.componentOf && component.unit &&
        <p className={styles.inlineNote}>组成总量：{component.componentOf} · {percentage ? "原值单位" : "单位"}：{component.unit}</p>}
      {rows.some((row) => row.publicApi === false) && <p className={styles.textureKey}><span /> 无公开 API</p>}
      {percentage && rows.some((row) => row.total === 0 || row.total === null) && <p className={styles.inlineNote}>总量为零或成分缺失的项目没有可定义的占比。</p>}
      {stacked && !percentage && rows.some((row) => row.total === null) && <p className={styles.inlineNote}>成分缺失的项目不绘制总量。</p>}
      <div className={styles.scrollChart} data-frame-plot-min-width={minPlotWidth}>
        <div className={styles.plot} style={{ minWidth: minPlotWidth, minHeight: 235 + axisHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 30, left: 18, right, bottom: 5 }} barCategoryGap={stacked ? "22%" : "10%"} barGap={3}>
              <defs><ApiPattern id={texture} /></defs>
              <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray={chartTheme.gridDash} />
              <XAxis
                dataKey="name" interval={0} height={axisHeight} tickLine={false} axisLine={false}
                tick={(tick: AxisTickPosition) => {
                  const row = rows[tick.index ?? 0];
                  const mark = spec.kind === "stack" && row
                    ? row.total === null ? "缺测" : row.total === 0 ? formatValue(0, unit) : null
                    : null;
                  return <g>
                    <ModelAxisTick {...tick} model={row} />
                    {mark !== null && tick.x !== undefined && tick.y !== undefined && <text x={tick.x} y={tick.y - 17} textAnchor="middle"
                      fontSize={11} fontWeight={650} fill="var(--ink)" stroke="var(--surface)" strokeWidth={3}
                      paintOrder="stroke" data-stack-total-state={row.total === null ? "missing" : "zero"}>
                      {mark}
                    </text>}
                  </g>;
                }}
              />
              <YAxis domain={axis.domain} ticks={axis.ticks} allowDataOverflow tickFormatter={(value: number) => formatValue(value, unit)} tick={{ ...chartTheme.tick, fill: "var(--muted)" }} width={62} tickLine={false} axisLine={false} />
              <Tooltip
                cursor={false} isAnimationActive={false}
                content={({ active, payload }) => {
                  const row: (MetricRow & { total: number | null }) | undefined = payload?.[0]?.payload;
                  if (!active || !row) return null;
                  const values = spec.measures.map((item, index) => {
                    const raw = row.values[index];
                    const amount = raw === null ? "—" : formatValue(raw, item.format);
                    return { label: item.label, value: percentage && raw !== null ? `${valueFor(row, index) === null ? "占比未定义" : formatValue(valueFor(row, index)!, "percent")} · ${amount}` : amount };
                  });
                  if (stacked) values.push({ label: "合计", value: row.total === null ? "成分缺失" : formatValue(row.total, spec.measures[0].format) });
                  return <ChartReadout name={row.name} provider={row.provider} values={values} note={row.publicApi === false ? "无公开 API" : null} />;
                }}
              />
              {spec.measures.map((item, index) => (
                <Bar
                  key={index} stackId={stacked ? "stack" : undefined} name={item.label}
                  dataKey={(row: MetricRow & { total: number | null }) => valueFor(row, index)}
                  fill={benchmarkColor(item.label)} isAnimationActive={false} maxBarSize={48}
                  shape={({ x, y, width, height, payload: row }: SegmentShape) => {
                    if (x === undefined || y === undefined || width === undefined || height === undefined || !row) return <g />;
                    const value = valueFor(row, index);
                    if (value === null) return <g />;
                    const top = Math.min(y, y + height);
                    const bottom = Math.max(y, y + height);
                    const last = row.values.findLastIndex((entry) => entry !== null && entry > 0);
                    const topOfStack = stacked && index === last;
                    const caps: [number, number, number, number] = height < 0 ? [0, 0, 3, 3] : [3, 3, 0, 0];
                    const radius = !stacked || topOfStack ? caps : 0;
                    const dims = { x, y, width, height, radius };
                    const label = formatValue(value, percentage ? "percent" : item.format);
                    const room = width >= label.length * 5.4 + 5;
                    const segmentLabel = room && (!stacked || (Math.abs(height) >= 23 && value > 0));
                    const exactGroup = !stacked && colorMode === "brand" && (customRows || row.authored);
                    const toneByRow = stacked || exactGroup;
                    const fill = toneByRow ? row.color : colorMode === "brand"
                      ? chartBarFill(row.color, tones[index], surface, ink)
                      : byMeasure ? benchmarkColor(item.label) : chartBarFill(benchmarkColor(item.label), 1, surface, ink);
                    const border = exactGroup || byMeasure || (stacked && (customRows || uses(style, "background")))
                      ? barOutline(fill, surface, ink, exactGroup && tones[index] < 1) : undefined;
                    return (
                      <g data-benchmark-bar={item.label} opacity={selected && selected !== item.label ? 0.23 : 1}>
                        <Rectangle {...dims} fill={fill} fillOpacity={toneByRow ? tones[index] : 1} />
                        {border && <InsetBarEdge x={x} y={y} width={width} height={height} color={border} rounded={!stacked || topOfStack} />}
                        {row.publicApi === false && <Rectangle {...dims} fill={`url(#${texture})`} />}
                        {segmentLabel && <text x={x + width / 2} y={stacked ? (top + bottom) / 2 : height < 0 ? bottom + 9 : top - 8} textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={550} fill="var(--ink)" stroke="var(--surface)" strokeWidth={2.4} paintOrder="stroke" pointerEvents="none">{label}</text>}
                        {spec.kind === "stack" && topOfStack && <text x={x + width / 2} y={top - 8} textAnchor="middle" dominantBaseline="central" fontSize={12} fontWeight={650} fill="var(--ink)" pointerEvents="none">{row.total === null ? "—" : formatValue(row.total, unit)}</text>}
                      </g>
                    );
                  }}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      {percentage && <div className={styles.scrollChart} tabIndex={0} role="region" aria-label="各组成项的原值和占比">
        <table className={styles.shareDetail} data-testid="library-share-details" data-png-measure-table="">
          <caption>组成明细 · 原值及占比</caption>
          <thead><tr><th scope="col">对象</th>{spec.measures.map(item => <th scope="col" key={item.label}>{item.label}</th>)}<th scope="col">合计</th></tr></thead>
          <tbody>{rows.map((row, index) => <tr key={index}>
            <th scope="row">{row.name}</th>
            {spec.measures.map((measure, col) => {
              const raw = row.values[col];
              const share = valueFor(row, col);
              return <td key={measure.label}>{raw === null ? "缺测" : <>{formatValue(raw, measure.format)}
                {share !== null && <small>{formatValue(share, "percent")}</small>}</>}</td>;
            })}
            <td>{row.total === null ? "成分缺失" : row.total === 0 ? "0（无占比）" : formatValue(row.total, spec.measures[0].format)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {position === "bottom" && <SeriesLegend sample={sample} selected={selected} onSelect={setSelected} items={legend} />}
    </>
  );
}

function GroupView({ spec, rowColors, dark, library, figureStyle, authoredRows }: MetricProps) {
  const sample = useStylePreview();
  const [localAxis, setLocalAxis] = useChartChoice("groupAxis", "model");
  const axisMode = library?.settings.groupAxis ?? localAxis;
  function setAxisMode(groupAxis: "model" | "benchmark") {
    if (library) library.update({ groupAxis });
    else setLocalAxis(groupAxis);
  }
  const byBenchmark = axisMode === "benchmark";
  return <>
    {!sample && <div className={styles.controls} data-export-exclude="true" role="group" aria-label="横坐标">
      <button type="button" id="group-axis-model" className={motion.interactivePill} aria-pressed={!byBenchmark}
        onClick={() => { if (byBenchmark) setAxisMode("model"); }}>横坐标：按模型（柱=测评）</button>
      <button type="button" id="group-axis-benchmark" className={motion.interactivePill} aria-pressed={byBenchmark}
        onClick={() => setAxisMode("benchmark")}>横坐标：按测评榜单（柱=模型）</button>
    </div>}
    <div key={axisMode} className={axisMode === null ? undefined : motion.panelSwitch}>
      {byBenchmark ? <BenchmarkGroups spec={spec} rowColors={rowColors} dark={dark} library={library} figureStyle={figureStyle} authoredRows={authoredRows} /> : <SegmentedColumns spec={spec} rowColors={rowColors} dark={dark} library={library} figureStyle={figureStyle} authoredRows={authoredRows} />}
    </div>
  </>;
}

function BenchmarkGroups({ spec, rowColors, dark, library, figureStyle, authoredRows }: MetricProps) {
  const style = library?.settings.figureStyle ?? figureStyle;
  const { surface, ink } = style ? { surface: style.background, ink: figureInk(style, style.text) } : chartSurfaceTokens(dark === true);
  const sample = useStylePreview();
  const [highlight, setSelected] = useChartChoice("modelHighlight", null);
  const position = useLegendPosition();
  const selected = position === "hidden" ? null : highlight;
  const axis = segmentAxis(spec, []);
  const measures = spec.measures.map((measure, index) => ({ ...measure, index, values: spec.rows.map(row => row.values[index]) }));
  const legend = spec.rows.map((row, index) => ({
    label: row.name, choiceKey: metricKey(row), provider: row.provider, color: rowColors[index],
    swatchEdge: authoredRows?.[index] || uses(style, "palette") || uses(style, "background") ? barOutline(rowColors[index], surface, ink) : undefined,
  }));
  const groupWidth = Math.max(...measures.map(measure => {
    const labelWidth = Math.max(36, ...spec.rows.map(row => {
      const value = row.values[measure.index];
      return value === null ? 0 : formatValue(value, measure.format).length * 7 + 8;
    }));
    return Math.max(measure.label.length * 10, (labelWidth + 4) * spec.rows.length / 0.82);
  }));
  return <>
    {position === "top" && <SeriesLegend sample={sample} items={legend} selected={selected} onSelect={setSelected} />}
    <div className={styles.scrollChart}>
      <div className={styles.plot} style={{ minWidth: Math.max(490, groupWidth * measures.length + 110), minHeight: 410 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={measures} margin={{ top: 44, left: 14, right: 24, bottom: 10 }} barCategoryGap="10%" barGap={4}>
            <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray={chartTheme.gridDash} />
            <XAxis dataKey="label" interval={0} height={122} tick={{ ...chartTheme.tick, fill: "var(--ink)", fontWeight: 650, fontSize: 12, dy: 96 }} tickLine={false} />
            <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={value => formatValue(value, measures[0].format)} tick={{ ...chartTheme.tick, fill: "var(--muted)" }} tickLine={false} axisLine={false} />
            <Tooltip cursor={false} isAnimationActive={false} content={({ active, label }) => {
              const measure = measures.find(item => item.label === label);
              if (!active || !measure) return null;
              return <ChartReadout name={measure.label} provider="" note={null} values={spec.rows.map(row => {
                const value = row.values[measure.index];
                return { label: row.name, value: value === null ? "—" : formatValue(value, measure.format) };
              })} />;
            }} />
            {spec.rows.map((row, index) => {
              const shortLabel = splitModelLabel(row.name).name;
              const trimmedLabel = shortLabel.length > 18 ? shortLabel.slice(0, 17) + "…" : shortLabel;
              return (
                <Bar
                  key={index}
                  name={row.name}
                  dataKey={`values[${index}]`}
                  fill={rowColors[index]}
                  isAnimationActive={false}
                  shape={({ x, y, width, height, payload }: {
                    x?: number;
                    y?: number;
                    width?: number;
                    height?: number;
                    payload?: typeof measures[number];
                  }) => {
                    if (x === undefined || y === undefined || width === undefined || height === undefined || !payload) return <g />;
                    const value = payload.values[index];
                    if (value === null) return <g />;
                    const top = Math.min(y, y + height);
                    const bottom = Math.max(y, y + height);
                    const cx = x + width / 2;
                    const logoSize = width >= 24 ? 16 : 14;
                    const formatted = formatValue(value, payload.format);
                    const faded = Boolean(selected && selected !== legend[index].choiceKey);
                    return (
                      <g opacity={faded ? 0.23 : 1}>
                        <Rectangle x={x} y={y} width={width} height={height} radius={[3, 3, 0, 0]} fill={rowColors[index]} />
                        {legend[index].swatchEdge && <InsetBarEdge x={x} y={y} width={width} height={height} color={legend[index].swatchEdge} />}
                        <text
                          x={cx}
                          y={top - 7}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={10.5}
                          fontWeight={600}
                          fill="var(--ink)"
                          stroke="var(--surface)"
                          strokeWidth={2}
                          paintOrder="stroke"
                          pointerEvents="none"
                        >
                          {formatted}
                        </text>
                        <CenteredSvgModelAttribution model={row} x={cx} y={top - 16 - logoSize} size={logoSize} />
                        <text
                          x={cx}
                          y={bottom + 8}
                          transform={`rotate(-40, ${cx}, ${bottom + 8})`}
                          textAnchor="end"
                          dominantBaseline="central"
                          fontSize={10}
                          fontWeight={500}
                          fill="var(--ink)"
                          pointerEvents="none"
                        >
                          {trimmedLabel}
                        </text>
                      </g>
                    );
                  }}
                />
              );
            })}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
    {position === "bottom" && <SeriesLegend sample={sample} items={legend} selected={selected} onSelect={setSelected} />}
  </>;
}

/** The exported image needs the index as real text, not a CSS list marker. */
export function RadarLabelKey({ measures }: { measures: readonly Pick<ChartMeasure, "label" | "unit">[] }) {
  return <ol className={styles.radarIndex} aria-label="雷达轴与指标">
    {measures.map(({ label, unit }, i) => <li key={i}>
      <span data-radar-key="">{i + 1}.</span><span data-radar-name="">{label}{unit && " · " + unit}</span>
    </li>)}
  </ol>;
}

function RadarView({ spec, rowColors, library, source, sample, selection }: MetricProps & { source: MetricChartSpec; sample?: boolean; selection?: readonly number[] }) {
  const [highlight, setSelected] = useChartChoice("modelHighlight", null);
  const style = library?.settings.figureStyle;
  const position = useLegendPosition(style?.legend);
  const selected = position === "hidden" ? null : highlight;
  const rows = spec.rows;
  const maximumValue = Math.max(0, ...rows.flatMap((row) => row.values.filter((value): value is number => value !== null)));
  const maximum = spec.measures.every((measure) => measure.format === "percent") && maximumValue <= 100
    ? 100 : scoreAxis(maximumValue).maximum;
  const axes = spec.measures.map((measure, index) => ({ name: measure.label, values: rows.map((row) => row.values[index]) }));
  if (rows.every(row => row.values.every(value => value === null))) return <p className={styles.empty}>没有可绘制的指标值。</p>;
  const paints = radarSeries(source.rows, rowColors, selection, style);
  const plan = radarLabels(spec.measures);
  const plotMinWidth = plan?.minWidth ?? 520;
  const foreground = !!plan || uses(style, "fontSize");
  const scale = <PolarRadiusAxis domain={[0, maximum]} tickCount={5}
    tickFormatter={(value: number) => value === 0 ? "" : formatValue(value, "number")}
    tick={{ ...chartTheme.tick, fill: "var(--muted)", fontSize: 10, ...(foreground && {
      stroke: "var(--surface)", strokeWidth: 3, paintOrder: "stroke", dx: 6, pointerEvents: "none",
    }) }} />;
  const legend = <SeriesLegend sample={sample} selected={selected} onSelect={setSelected} items={paints} />;
  return (
    <>
      {position === "top" && legend}
      <div className={styles.scrollChart} data-frame-plot-min-width={plotMinWidth}>
        <div className={styles.plot} style={{ minWidth: plotMinWidth, height: plan?.height }}>
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={axes} outerRadius={plan?.radius ?? "70%"}>
              <PolarGrid stroke="var(--line)" />
              <PolarAngleAxis dataKey="name" tickSize={plan?.tickSize ?? 8}
                tick={plan ? ({ index = 0, x = 0, y = 0 }: AxisTickPosition) => {
                  const tick = plan.ticks[index];
                  const left = x + tick.dx;
                  return <text fill="var(--muted)" fontSize={plan.size} textAnchor={tick.anchor} dominantBaseline="central"
                    aria-label={spec.measures[index].label} data-radar-label={index}>
                    {tick.lines.map((line, i) => <tspan key={i} x={left}
                      y={y + tick.dy + (i - (tick.lines.length - 1) / 2) * plan.lineHeight}>{line}</tspan>)}
                  </text>;
                } : { ...chartTheme.tick, fill: "var(--muted)" }} />
              {!foreground && scale}
              <Tooltip
                isAnimationActive={false}
                content={({ active, payload, label }) => {
                  const axis: typeof axes[number] | undefined = payload?.[0]?.payload;
                  if (!active || !axis) return null;
                  const measure = spec.measures.find((item) => item.label === axis.name);
                  const values = rows.flatMap((row, index) => {
                    const value = axis.values[index];
                    return value === null || (selected !== null && paints[index].choiceKey !== selected) ? [] : [{ label: row.name, value: formatValue(value, measure?.format ?? "number") }];
                  });
                  return <ChartReadout name={typeof label === "string" ? label : axis.name} provider={selected === null ? "" : paints.find(item => item.choiceKey === selected)?.provider ?? ""} values={values} note={null} />;
                }}
              />
              {rows.map((row, index) => (
                <Radar
                  key={index} name={row.name} dataKey={(axis: typeof axes[number]) => axis.values[index]}
                  stroke={paints[index].color} fill={paints[index].color}
                  shape={radarOutline(paints[index])}
                  strokeWidth={2} strokeDasharray={paints[index].dash === "solid" ? undefined : paints[index].dash}
                  dot={({ cx, cy, index: dotIdx }: { cx?: number; cy?: number; index?: number }) => cx === undefined || cy === undefined || dotIdx === undefined || row.values[dotIdx] === null ? <g key={`empty-${dotIdx ?? 0}`} /> : paints[index].symbol === "square"
                    ? <rect key={`dot-${dotIdx ?? 0}`} x={cx - 3} y={cy - 3} width={6} height={6} fill={paints[index].color} stroke={paints[index].edge} />
                    : paints[index].symbol === "diamond" ? <path key={`dot-${dotIdx ?? 0}`} d={`M ${cx} ${cy - 4} l 4 4 -4 4 -4 -4 Z`} fill={paints[index].color} stroke={paints[index].edge} />
                    : <circle key={`dot-${dotIdx ?? 0}`} cx={cx} cy={cy} r={3} fill={paints[index].color} stroke={paints[index].edge} />} fillOpacity={selected && selected !== paints[index].choiceKey ? 0.015 : 0.11}
                  strokeOpacity={selected && selected !== paints[index].choiceKey ? 0.15 : 1} isAnimationActive={false}
                />
              ))}
              {foreground && scale}
            </RadarChart>
          </ResponsiveContainer>
        </div>
      </div>
      {plan?.indexed && <RadarLabelKey measures={spec.measures} />}
      <p className={styles.inlineNote}>原值 · 各轴共用 0–{formatValue(maximum, "number")} 刻度</p>
      {position === "bottom" && legend}
    </>
  );
}

export function MetricView({ spec: source, rowColors, selection, sample, ...appearance }: MetricAppearance & { spec: MetricChartSpec; rowColors?: readonly string[]; selection?: readonly number[]; sample?: boolean }) {
  // Derive slots from the full identity set before filtering and ranking. Legacy
  // metric rows have no stable IDs, so never attach a per-row edit to an index.
  const custom = activeFigure(appearance.library?.settings.figureStyle);
  const palette = rowColors ?? (custom && uses(custom, "palette") ? metricPalette(custom, source.rows, source.kind === "category")
    : resolveModelColorList(source.rows, appearance.paletteMode ?? "provider", {}, {}, [], !!appearance.dark));
  const spec = selection ? { ...source, rows: selection.map(index => source.rows[index]) } : source;
  const colors = selection ? selection.map(index => palette[index]) : palette;
  const fullRoster = source.kind === "column" || source.kind === "multiples" ? galleryColumnRosterLabels(source.rows) : undefined;
  const rosterLabels = selection && fullRoster ? selection.map(index => fullRoster[index]) : fullRoster;
  const props = { spec, rowColors: colors, ...appearance, sourcePositions: selection, galleryRosterLabels: rosterLabels };
  switch (spec.kind) {
    case "column": return <ColumnView {...props} />;
    case "category": return <CategoryView {...props} />;
    case "multiples": return <BenchmarkTiles {...props} />;
    case "matrix": return <RankView spec={spec} rowColors={colors} figureStyle={custom} />;
    case "radar": return <RadarView {...appearance} spec={spec} rowColors={palette} selection={selection} source={source} sample={sample} />;
    case "group": return <GroupView {...props} />;
    default: return <SegmentedColumns {...props} />;
  }
}
