import { galleryColumnRosterLabels } from "./gallery-column-roster";
import { galleryColumnEditorKey } from "../../../shared/charts/gallery-column-presentation";
import { PaperTool } from "./paper-controls";
import { useChartChoice, useLegendPosition, useStylePreview } from "./chart-preview";
import { useState } from "react";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from "recharts";
import { figureHeaderUnit, nativeMatrixFigureUnit } from "../../../shared/figure-frame";
import { activeFigure, paints as uses } from "../../../shared/figure-style";
import { metricPalette, radarSeries } from "./metric-paint";
import { resolveModelColorList } from "../color-palette";
import { ChartReadout } from "../chart-tooltip";
import { chartTheme } from "../chart-theme";
import type { AxisTickPosition } from "../model-axis-tick";
import { scoreAxis } from "../model-ranking";
import { ScoreChart, type ColumnAxis } from "../score-chart";
import { formatValue, type ChartMeasure, type MetricChartSpec, type MetricRow } from "./chart-spec";
import { radarOutline, SeriesLegend } from "./series-legend";
import { RankView } from "./rank-view";
import { radarLabels } from "./radar-labels";
import styles from "./library.module.css";
import { GroupView, SegmentedColumns } from "./metric-grouped-bars";
import type { MetricAppearance, MetricProps } from "./metric-view-types";
export type { MetricAppearance } from "./metric-view-types";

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
      ...(edit ? { galleryEditLabel: `编辑柱子：${rosterLabels[rowIndex].full} · ${row.provider} · 原表第 ${sourcePosition + 1} 行 · ${formatValue(score, measure.format)}` } : {}),
    }];
  }).sort((a, b) => measure.better === "higher" ? b.score - a.score : a.score - b.score);
  if (!models.length) return <p className={styles.empty}>这一指标没有可绘制的值。</p>;
  return <ScoreChart styleOptions={{ labelPosition, dark, figureStyle: library?.settings.figureStyle }} models={models} metric={measure.label} selectedProvider={null} plotId={plotId} valueAxis={valueAxis} onActivateModel={galleryColumnView && onGalleryColumnActivate ? (id, trigger, paint) => onGalleryColumnActivate(id, trigger, paint, measure.label) : undefined} formatLabel={(value) => formatValue(value, measure.format)} />;
}

export function columnMeasureIndex(spec: Pick<MetricChartSpec, "measures">, metricLabel: string | undefined) {
  return Math.max(0, spec.measures.findIndex(item => item.label === metricLabel));
}

function ColumnView({ spec, ...appearance }: MetricProps) {
  const sample = useStylePreview();
  const [localSelection, setLocalSelection] = useState(0);
  const { library } = appearance;
  const selected = library
    ? columnMeasureIndex(spec, library.settings.metricLabel)
    : localSelection;
  function setSelected(index: number) {
    if (library) library.update({ metricLabel: spec.measures[index].label });
    else setLocalSelection(index);
  }
  const measure = spec.measures[selected];
  return (
    <>
      {sample ? <p className={styles.inlineNote}>{measure.label} · {measure.better === "higher" ? "越高越好" : "越低越好"}</p> : <div className={styles.controls}>
        <PaperTool name="metric" caption={<label>指标<span style={{ overflowWrap: "anywhere" }}>{measure.label}</span></label>}>
          <label>指标
            <select id="library-metric-select" data-export-selected-label="true" value={selected} onChange={e => setSelected(Number(e.target.value))}>
              {spec.measures.map((item, index) => <option key={index} value={index}>{item.label}</option>)}
            </select>
          </label>
        </PaperTool>
        <span>{measure.better === "higher" ? "越高越好" : "越低越好"} · 显示全部有效项</span>
      </div>}
      {appearance.onGalleryColumnActivate && <PaperTool name="column-hint">
        <p className={styles.inlineNote} data-export-exclude="true">点柱子可改颜色和显示标签，不改分数。</p>
      </PaperTool>}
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
