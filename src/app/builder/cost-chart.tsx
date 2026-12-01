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

import { ChartReadout } from "./chart-tooltip";
import { splitModelLabel } from "./model-label";
import { chartTheme } from "./chart-theme";
import { modelBrand } from "./model-brand";
import { type CostedModel, formatSecondaryValue, formatScore, isTokenVolume, paretoFrontier, providerBrand, scoreAxis, type SortDirection } from "./model-ranking";
import { PointLabels, type PlotGeometry } from "./point-labels";
import { ChartSubBar, type ChartWatermarkOptions } from "./score-chart";
import styles from "./builder.module.css";

interface PointShape {
  cx?: number;
  cy?: number;
  payload?: CostedModel & { color?: string };
}

export type ScatterLabelMode = "none" | "frontier" | "all";

export function visibleCostModels(models: CostedModel[], scale: "log" | "linear" | undefined): CostedModel[] {
  return scale === "linear" ? models : models.filter((model) => model.cost > 0);
}

function familyName(name: string): string {
  return splitModelLabel(name).name.trim();
}

function effortFamily(model: CostedModel): string {
  return JSON.stringify([model.provider, familyName(model.name)]);
}

export function CostChart({
  models: knownModels,
  metric,
  sortDirection,
  selectedProvider,
  labelMode,
  onLabelModeChange,
  connectEfforts,
  onConnectEffortsChange,
  customColors,
  costLabel,
  xScaleMode,
  yBaselineMode,
  dark,
  styleOptions,
}: {
  models: CostedModel[];
  metric: string;
  sortDirection: SortDirection;
  selectedProvider: string | null;
  labelMode: ScatterLabelMode;
  connectEfforts?: boolean;
  onConnectEffortsChange?: (next: boolean) => void;
  onLabelModeChange?: (mode: ScatterLabelMode) => void;
  customColors?: Record<string, string>;
  costLabel?: string;
  xScaleMode?: "log" | "linear";
  yBaselineMode?: "auto" | "zero";
  dark?: boolean;
  styleOptions?: ChartWatermarkOptions;
}) {
  const isLinearX = xScaleMode === "linear";
  const models = visibleCostModels(knownModels, xScaleMode);
  const hiddenZeroCount = knownModels.length - models.length;
  if (!models.length) {
    return <>
      <ChartSubBar styleOptions={styleOptions} />
      <div className={styles.empty}>{hiddenZeroCount
        ? "当前已知值均为 0。切换线性尺度可查看这些记录。"
        : "当前没有已知的横轴数值。"}</div>
    </>;
  }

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
  const { maximum: yMax, ticks: rawScoreTicks } = scoreAxis(Math.max(0, maxScore));
  const isEloRange = yBaselineMode !== "zero" && minScore > 200 && maxScore > 0 && minScore / maxScore > 0.7;
  const negativeAxis = minScore < 0 ? scoreAxis(-minScore) : null;
  const yMin = isEloRange ? Math.max(0, Math.floor((minScore - Math.max(10, maxScore - minScore) * 0.35) / 50) * 50) : -(negativeAxis?.maximum ?? 0);
  const scoreTicks = isEloRange
    ? rawScoreTicks.filter((tick) => tick >= yMin)
    : [...(negativeAxis?.ticks.slice(1).reverse().map(tick => -tick) ?? []), ...rawScoreTicks];
  const yMid = (yMin + yMax) / 2;
  const midpointCost = isLinearX ? (xMin + xMax) / 2 : Math.sqrt(xMin * xMax);
  const frontier = paretoFrontier(models, sortDirection, "asc");
  const lowerScoreIsBetter = sortDirection === "asc";
  const families = new Map<string, CostedModel[]>();
  if (connectEfforts) {
    for (const model of models) {
      const key = effortFamily(model);
      const group = families.get(key);
      if (group) group.push(model);
      else families.set(key, [model]);
    }
  }
  const paths = [...families.values()].filter(group => group.length >= 2)
    .map(group => [...group].sort((a, b) => a.cost - b.cost));
  const singleton = (model: CostedModel) => families.get(effortFamily(model))?.length === 1;
  const seriesLabels = [...paths.map(path => path[path.length - 1]), ...models.filter(singleton)];
  const formatX = (value: number) => formatSecondaryValue(value, costLabel);
  const labeledModels = labelMode === "none" ? [] : labelMode === "frontier" ? frontier : connectEfforts && paths.length ? seriesLabels : models;

  return (
    <div className={styles.chartScroll}>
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
      <div id="builder-cost-plot" className={styles.plot} aria-label={`${metric} vs. ${axisCostLabel}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 18, right: 28, bottom: 38, left: 22 }}>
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
              ticks={scoreTicks.length >= 2 ? scoreTicks : undefined} width={54} tickFormatter={formatScore}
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
                return <polyline key={effortFamily(first)} data-effort-family={familyName(first.name)}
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
                    r={6.2}
                    opacity={connectEfforts && payload && singleton(payload) ? 0.28 : 1}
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
                  models={labeledModels.map((model) => ({
                    name: connectEfforts && !singleton(model) ? familyName(model.name) : model.name,
                    provider: model.provider, x: model.cost, y: model.score, opacity: singleton(model) ? 0.28 : 1,
                  }))}
                  avoidPoints={models.map((model) => ({ name: model.name, provider: model.provider, x: model.cost, y: model.score }))}
                  selectedProvider={selectedProvider}
                  geometry={geometry}
                />
              )} />
            )}
            <Tooltip cursor={false} isAnimationActive={false} content={({ active, payload }) => {
              const model: CostedModel | undefined = payload?.[0]?.payload;
              return active && model ? <ChartReadout name={model.name} provider={model.provider}
                values={[{ label: metric, value: formatScore(model.score) }, { label: costLabel ?? "每任务成本", value: formatX(model.cost) }]}
                note={model.publicApi === false ? "无公开 API" : null} /> : null;
            }} />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
