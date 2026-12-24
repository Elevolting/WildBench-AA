import { useStylePreview } from "./chart-library/chart-preview";
import {
  CartesianGrid,
  Customized,
  ReferenceArea,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { CostPlot } from "./_leaderboards/ranking-chart-data";
import { ChartReadout } from "./chart-tooltip";
import { chartLabelsFor, withProvider, type ChartLabel } from "./_leaderboards/ranking-chart-labels";
import { chartTheme } from "./chart-theme";
import { modelBrand } from "./model-brand";
import { type CostedModel, formatSecondaryValue, formatScore, isTokenVolume, paretoFrontier, providerBrand, scoreAxis, signedScoreAxis, type SortDirection } from "./model-ranking";
import { PointLabels, type PlotGeometry } from "./point-labels";
import { ChartSubBar, type ChartWatermarkOptions } from "./chart-sub-bar";
import styles from "./builder.module.css";
import scoreStyles from "./score-chart.module.css";

type CostPoint = CostedModel & { pointIndex: number; chartLabel: ChartLabel; color?: string };

interface PointShape {
  cx?: number;
  cy?: number;
  payload?: CostPoint;
}

export type ScatterLabelMode = "none" | "frontier" | "all";

function effortFamily(model: CostPoint): string {
  return JSON.stringify([model.provider, model.chartLabel.name, model.endpoint, model.serviceTier]);
}

export function CostChart({
  plot,
  metric,
  sortDirection,
  selectedProvider,
  labelMode,
  onLabelModeChange,
  connectEfforts,
  onConnectEffortsChange,
  customColors,
  costLabel,
  yBaselineMode,
  dark,
  styleOptions,
}: {
  plot: CostPlot;
  metric: string;
  sortDirection: SortDirection;
  selectedProvider: string | null;
  labelMode: ScatterLabelMode;
  connectEfforts?: boolean;
  onConnectEffortsChange?: (next: boolean) => void;
  onLabelModeChange?: (mode: ScatterLabelMode) => void;
  customColors?: Record<string, string>;
  costLabel?: string;
  yBaselineMode?: "auto" | "zero";
  dark?: boolean;
  styleOptions?: ChartWatermarkOptions;
}) {
  const { rows, hiddenZeroCount, scale } = plot;
  const sample = useStylePreview();
  const isLinearX = scale === "linear";
  if (!rows.length) {
    return <>
      <ChartSubBar styleOptions={styleOptions} />
      <div className={styles.empty}>{hiddenZeroCount
        ? "当前已知值均为 0。切换线性尺度可查看这些记录。"
        : "当前没有已知的横轴数值。"}</div>
    </>;
  }

  const labels = chartLabelsFor(rows);
  const models: CostPoint[] = rows.map((model, pointIndex) => ({ ...model, pointIndex, chartLabel: labels[pointIndex] }));
  const axisCostLabel = costLabel
    ? `${costLabel}（${isLinearX ? "线性尺度" : "对数尺度"}）`
    : `每任务成本（USD，${isLinearX ? "线性尺度" : "对数尺度"}）`;
  const costs = models.map((model) => model.cost);
  const firstDecade = isLinearX ? 0 : Math.floor(Math.log10(Math.min(...costs)));
  const lastDecade = isLinearX ? 0 : Math.max(firstDecade + 1, Math.ceil(Math.log10(Math.max(...costs))));
  const decades = Array.from({ length: lastDecade - firstDecade + 1 }, (_, i) => 10 ** (firstDecade + i));
  const linearAxis = scoreAxis(Math.max(...costs));
  const tokenAxis = isTokenVolume(costLabel);
  const minCost = Math.min(...costs);
  const xMin = isLinearX ? 0 : tokenAxis ? minCost * 0.9 : decades[0];
  const xMax = isLinearX ? linearAxis.maximum : decades[decades.length - 1];
  const baseTicks = isLinearX
    ? linearAxis.ticks
    : decades.length <= 4
      ? decades.flatMap((base, index) => index === decades.length - 1 ? [base] : [base, 2 * base, 5 * base])
      : decades.filter((_, index) => index % Math.ceil(decades.length / 8) === 0 || index === decades.length - 1);
  const ticks = tokenAxis && !isLinearX
    ? decades.flatMap(base => [1, 2, 3, 4, 5, 6, 7, 8, 9].map(step => base * step)).filter(tick => tick >= xMin && tick <= xMax)
    : baseTicks;
  const scores = models.map((model) => model.score);
  const maxScore = Math.max(...scores);
  const minScore = Math.min(...scores);
  const { minimum, maximum: yMax, ticks: rawScoreTicks } = signedScoreAxis(minScore, maxScore, undefined);
  const isEloRange = yBaselineMode !== "zero" && minScore > 200 && maxScore > 0 && minScore / maxScore > 0.7;
  const yMin = isEloRange ? Math.max(0, Math.floor((minScore - Math.max(10, maxScore - minScore) * 0.35) / 50) * 50) : minimum;
  const scoreTicks = isEloRange
    ? rawScoreTicks.filter((tick) => tick >= yMin)
    : rawScoreTicks;
  const scoreAxisWidth = Math.max(54, ...scoreTicks.map(tick => formatScore(tick).length * 8 + 22));
  const yMid = (yMin + yMax) / 2;
  const midpointCost = isLinearX ? (xMin + xMax) / 2 : Math.sqrt(xMin * xMax);
  const frontier = paretoFrontier(models, sortDirection, "asc");
  const onFrontier = new Set(frontier);
  const lowerScoreIsBetter = sortDirection === "asc";
  const families = new Map<string, CostPoint[]>();
  if (connectEfforts) {
    for (const model of models) {
      const key = effortFamily(model);
      const group = families.get(key);
      if (group) group.push(model);
      else families.set(key, [model]);
    }
  }
  const paths = [...families.values()].filter(group =>
    group.some(model => model.chartLabel.effort !== group[0].chartLabel.effort))
    .map(group => [...group].sort((a, b) => a.cost - b.cost));
  const linked = new Set(paths.flat());
  const pointOpacity = (model: CostPoint) => paths.length && !linked.has(model) ? 0.28 : 1;
  const terminal = new Set(paths.map(path => path[path.length - 1]));
  const formatX = (value: number) => formatSecondaryValue(value, costLabel);
  const labeledModels = labelMode === "none" ? [] : models.filter(model =>
    labelMode === "frontier" ? onFrontier.has(model) : !linked.has(model) || terminal.has(model));
  // Connected series show one family label, retaining the endpoint even if the final effort differs.
  const seriesLabels = paths.length && labelMode === "all" ? chartLabelsFor(labeledModels.map(model =>
    linked.has(model) ? { ...model, name: model.chartLabel.name } : model)) : null;

  return (
    <div className={scoreStyles.chartScroll}>
      {(onLabelModeChange || onConnectEffortsChange) && (
        <div role="group" aria-label="散点标签显示模式" data-export-exclude="true"
          style={{ display: "flex", justifyContent: "flex-end", gap: 4, marginBottom: 6 }}>
          {onLabelModeChange && ([["all", "全部模型名"], ["frontier", "仅标前沿"], ["none", "纯点图"]] as const).map(([mode, label]) => (
            <button key={mode} type="button" data-testid={`scatter-label-${mode}`} aria-pressed={labelMode === mode}
              className={styles.chipBtn} style={labelMode === mode ? { background: "#6633ad", color: "#fff" } : undefined}
              onClick={() => onLabelModeChange(mode)}>{label}</button>
          ))}
          {onConnectEffortsChange && <button type="button" data-testid="scatter-connect-efforts" data-export-exclude="true"
            aria-pressed={Boolean(connectEfforts)} className={styles.chipBtn}
            style={connectEfforts ? { background: "#6633ad", color: "#fff" } : undefined}
            onClick={() => onConnectEffortsChange(!connectEfforts)}>连线同系多档位</button>}
        </div>
      )}
      <ChartSubBar styleOptions={styleOptions} />
      {hiddenZeroCount > 0 && <p className={styles.scoreCaption}>对数轴省略 {hiddenZeroCount} 条零值记录。切换线性尺度可查看。</p>}
      {tokenAxis && <div aria-label="厂商图例" style={{ display: "flex", flexWrap: "wrap", gap: "3px 10px", fontSize: 11 }}>
        {[...new Set(models.map(model => model.provider))].map(provider => <span key={provider}>
          <span style={{ color: customColors?.[provider] ?? providerBrand(provider).color }}>●</span> {provider}
        </span>)}
      </div>}
      <div id={sample ? undefined : "builder-cost-plot"} className={scoreStyles.plot} aria-label={`${metric} vs. ${axisCostLabel}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart accessibilityLayer={!sample} margin={{ top: 18, right: 28, bottom: 38, left: 22 }}>
            <CartesianGrid vertical={false} stroke={dark ? "rgba(148, 163, 184, 0.16)" : chartTheme.grid} strokeDasharray={chartTheme.gridDash} />
            <ReferenceArea
              x1={xMin} x2={midpointCost} y1={lowerScoreIsBetter ? yMin : yMid} y2={lowerScoreIsBetter ? yMid : yMax}
              fill={dark ? "rgba(52, 211, 153, 0.14)" : chartTheme.focusArea} fillOpacity={1} ifOverflow="hidden" stroke="none"
            />
            <ReferenceArea
              x1={midpointCost} x2={xMax} y1={lowerScoreIsBetter ? yMid : yMin} y2={lowerScoreIsBetter ? yMax : yMid}
              fill={dark ? "rgba(255, 255, 255, 0.03)" : chartTheme.opposingArea} stroke="none"
            />
            <XAxis
              type="number" dataKey="cost" scale={isLinearX ? "linear" : "log"} domain={[xMin, xMax]}
              ticks={ticks} tickFormatter={formatX} tickLine={false} axisLine={false}
              tick={dark ? { ...chartTheme.tick, fill: "#cbd5e1" } : chartTheme.tick} minTickGap={13} tickMargin={9}
              label={{ value: axisCostLabel, position: "bottom", offset: 16, fill: dark ? "#f1f5f9" : chartTheme.ink, fontSize: 12.5 }}
            />
            <YAxis
              type="number" dataKey="score" domain={[yMin, yMax]} allowDataOverflow
              tickLine={false} axisLine={false} tick={dark ? { ...chartTheme.tick, fill: "#cbd5e1" } : chartTheme.tick}
              ticks={scoreTicks.length >= 2 ? scoreTicks : undefined} width={scoreAxisWidth} tickFormatter={formatScore}
              label={{ value: metric, angle: -90, position: "insideLeft", fill: dark ? "#f1f5f9" : chartTheme.ink, fontSize: 12.5 }}
            />
            <Scatter
              data={frontier} line={{ stroke: dark ? "rgba(248, 250, 252, 0.82)" : chartTheme.frontier, strokeDasharray: "1 5", strokeLinecap: "round", strokeWidth: 2 }}
              shape={() => <g />} isAnimationActive={false}
            />
            {paths.length > 0 && <Customized component={({ xAxisMap, yAxisMap }: PlotGeometry) => {
              const x = xAxisMap?.["0"]?.scale;
              const y = yAxisMap?.["0"]?.scale;
              if (!x || !y) return null;
              return <g fill="none" pointerEvents="none">{paths.map(path => {
                const first = path[0];
                const color = customColors?.[first.provider] ?? modelBrand(first).color;
                return <polyline key={effortFamily(first)} data-effort-family={first.chartLabel.name}
                  data-endpoint={first.endpoint} data-service-tier={first.serviceTier}
                  points={path.map(model => `${x(model.cost)},${y(model.score)}`).join(" ")}
                  stroke={color} strokeWidth={1.5} strokeLinejoin="round" />;
              })}</g>;
            }} />}
            <Scatter
              data={models} isAnimationActive={false}
              shape={({ cx, cy, payload }: PointShape) => {
                const color = payload ? (payload.color ?? customColors?.[payload.provider] ?? modelBrand(payload).color) : "#60756c";
                return (
                  <circle
                    cx={cx} cy={cy}
                    data-testid={payload && `builder-cost-point-${payload.pointIndex}`} data-row-id={payload?.rowId}
                    aria-label={payload && `${withProvider(payload.chartLabel, payload.provider)} · ${metric} ${formatScore(payload.score)} · ${axisCostLabel} ${formatX(payload.cost)}`}
                    r={6.2}
                    opacity={payload ? pointOpacity(payload) : 1}
                    fill={color}
                    fillOpacity={selectedProvider && selectedProvider !== payload?.provider ? 0.2 : 0.94}
                    stroke={dark ? "#0f172a" : "#fff"} strokeWidth={1.5}
                  />
                );
              }}
            />
            {labeledModels.length > 0 && (
              <Customized component={(geometry: PlotGeometry) => (
                <PointLabels
                  models={labeledModels.map((model, index) => ({
                    name: model.name, compact: seriesLabels?.[index].compact ?? model.chartLabel.compact,
                    provider: model.provider, x: model.cost, y: model.score, opacity: pointOpacity(model),
                  }))}
                  avoidPoints={models.map((model) => ({ name: model.name, provider: model.provider, x: model.cost, y: model.score }))}
                  selectedProvider={selectedProvider}
                  geometry={geometry}
                />
              )} />
            )}
            {!sample && <Tooltip cursor={false} isAnimationActive={false} content={({ active, payload }) => {
              const model: CostPoint | undefined = payload?.[0]?.payload;
              return active && model ? <ChartReadout name={model.name} displayName={model.chartLabel.full} provider={model.provider}
                values={[{ label: metric, value: formatScore(model.score) }, { label: costLabel ?? "每任务成本", value: formatX(model.cost) }]}
                note={model.publicApi === false ? "无公开 API" : null} /> : null;
            }} />}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
