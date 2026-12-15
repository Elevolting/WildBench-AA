"use client";

import { useStylePreview } from "./chart-library/chart-preview";

import { providerSortOptions, type ProviderSort } from "../../shared/ranking-presentation";
import type { ChartSurfaceTokens } from "./chart-theme";
import { paintValue, type FigureStyle } from "../../shared/figure-style";
import { figureEdge, figureSurface } from "./figure-paint";

import { useState, type CSSProperties } from "react";
import type { multiModelSelection } from "./_leaderboards/multi-model-selection";
import { ProviderMark } from "./chart-tooltip";
import { meanScore } from "./ranking-publication";
import { chartLabelsFor, withProvider } from "./_leaderboards/ranking-chart-labels";
import { ModelAttributionMark } from "./model-attribution-mark";
import { compareMetric, competitionRanks, formatSecondaryEfficiency, formatSecondaryValue, secondaryMeasure, providerBrand, formatScorePercent, relativeScorePercent, scoreScale, type RankedModel, type SortDirection } from "./model-ranking";

type Common = { models: readonly RankedModel[]; metric: string; formatLabel: (value: number) => string; customColors: Record<string, string>; dark: boolean; figureStyle?: FigureStyle };
const colorFor = (provider: string, colors: Record<string, string>) => colors[provider] ?? providerBrand(provider).color;

type StudioChartProps = {
  models: readonly (RankedModel & { color: string })[];
  metric: string;
  formatLabel: (value: number) => string;
  dark: boolean;
  figureStyle?: FigureStyle;
};
const pill = (active: boolean, tokens: ChartSurfaceTokens): CSSProperties => ({
  border: `1px solid ${tokens.border}`,
  background: tokens.surface,
  color: tokens.ink,
  borderRadius: 6,
  fontSize: 12,
  fontWeight: active ? 700 : 400,
  padding: "6px 12px",
  cursor: "pointer",
});

export function LollipopRankingChart({
  models,
  metric,
  formatLabel,
  dark, figureStyle,
  highlightIds,
  sortDirection,
  referenceLine,
}: StudioChartProps & {
  highlightIds: readonly string[];
  sortDirection: SortDirection;
  referenceLine: { value: number; label: string } | null;
}) {
  const tokens = figureSurface(dark, figureStyle);
  const ranks = competitionRanks(models, sortDirection);
  const labels = chartLabelsFor(models);
  const position = scoreScale([...models.map(model => model.score), referenceLine?.value ?? 0]);
  return (
    <div data-testid="studio-lollipop" aria-label={`${metric} 排名`} style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums", overflowX: "auto" }}>
      <div style={{ minWidth: 560 }}>
        {models.map((model, index) => {
          const color = model.color;
          const edge = figureEdge(figureStyle, color);
          const highlighted = highlightIds.includes(model.rowId ?? "");
          return (
            <div
              key={model.rowId ?? index}
              data-row-id={model.rowId}
              style={{
                display: "grid",
                gridTemplateColumns: "38px minmax(150px, 1fr) minmax(160px, 2fr) 90px",
                alignItems: "center",
                gap: 10,
                minHeight: 43,
                borderBottom: `1px solid ${tokens.border}`,
              }}
            >
              <span style={{ color: tokens.muted, fontVariantNumeric: "tabular-nums" }}>
                #{ranks.get(model.score)}
              </span>
              <span style={{ display: "flex", gap: 7, alignItems: "center", minWidth: 0 }}>
                <ModelAttributionMark model={model} size={20} />
                <strong style={{ overflowWrap: "anywhere", paddingBlock: 5, fontWeight: paintValue(figureStyle, "fontWeight") }}>
                  {labels[index].full}
                </strong>
                {highlighted && (
                  <span aria-label="重点模型" style={{ color: "#f59e0b" }}>
                    ★
                  </span>
                )}
              </span>
              <span style={{ position: "relative", height: 24, display: "block" }}>
                {referenceLine && (
                  <span
                    title={`${referenceLine.label}: ${formatLabel(referenceLine.value)}`}
                    style={{
                      position: "absolute",
                      left: `${position(referenceLine.value)}%`,
                      height: "100%",
                      borderLeft: `1px dashed ${tokens.baseline}`,
                    }}
                  />
                )}
                <span
                  style={{
                    position: "absolute",
                    top: 11,
                    left: `${Math.min(position(0), position(model.score))}%`,
                    width: `${Math.abs(position(model.score) - position(0))}%`,
                    height: 2,
                    background: color,
                    boxShadow: edge && model.score ? `0 1px ${edge}` : undefined,
                  }}
                />
                <span
                  style={{
                    position: "absolute",
                    top: 6,
                    left: `${position(model.score)}%`,
                    width: 12,
                    height: 12,
                    transform: "translateX(-50%)",
                    borderRadius: "50%",
                    background: color,
                    boxShadow: `0 0 8px ${color}88`,
                    border: `1px solid ${edge ?? tokens.surface}`,
                  }}
                />
              </span>
              <strong style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: paintValue(figureStyle, "fontWeight") }}>
                {formatLabel(model.score)}
              </strong>
            </div>
          );
        })}
        {referenceLine && (
          <div
            style={{
              textAlign: "right",
              color: tokens.muted,
              fontSize: 12,
              paddingTop: 8,
            }}
          >
            ┊ {referenceLine.label}: {formatLabel(referenceLine.value)}
          </div>
        )}
      </div>
    </div>
  );
}

export function MultiModelCompareView({
  models,
  metric,
  costLabel,
  formatLabel,
  formatDifference,
  dark, figureStyle,
  sortDirection,
  selection,
}: StudioChartProps & {
  costLabel: string;
  formatDifference: (value: number) => string;
  sortDirection: SortDirection;
  selection: ReturnType<typeof multiModelSelection>;
}) {
  const sample = useStylePreview();
  const tokens = figureSurface(dark, figureStyle);
  const [notice, setNotice] = useState<string | null>(null);
  const labels = chartLabelsFor(models).map((label, index) => withProvider(label, models[index].provider));
  const selected = selection.selectedIndices;
  const chosen = (selection.canExport ? selected : [])
    .map((index) => ({ model: models[index], index }))
    .sort((a, b) => compareMetric(a.model.score, b.model.score, sortDirection) || a.index - b.index);
  const position = scoreScale(chosen.map(({ model }) => model.score));
  const best = chosen[0]?.model.score ?? 0;
  const costs = chosen.flatMap(({ model }) => model.cost === null ? [] : [model.cost]);
  const cheapest = costs.length ? Math.min(...costs) : null;
  const ranks = competitionRanks(models, sortDirection);
  const { kind, unit } = secondaryMeasure(costLabel);
  const ratioLabel = { currency: "成本比例", token: "用量比例", other: "副轴值比例" }[kind];
  return (
    <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}>
      {!sample && <div data-export-exclude="true" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
          <span id="studio-multi-count" style={{ fontSize: 13 }}>
            已选 {selection.selectedIds.length} 项 · 可选 {selection.limits.minimum} 至 {selection.limits.maximum} 项
          </span>
          {selection.hasPicks && models.length >= selection.limits.minimum && <button type="button" id="studio-multi-reset"
            style={pill(false, tokens)} onClick={() => { setNotice(null); selection.clear(); }}>
            {models.length >= 4 ? "改用当前前四项" : "改用当前全部"}
          </button>}
        </div>
        {(selection.issue || notice) && <p role="status" id="studio-multi-message"
          style={{ marginBottom: 8, fontSize: 13, color: tokens.negative }}>{selection.issue ?? notice}</p>}
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
          {models.map((model, index) => (
            <button
              key={model.rowId}
              type="button"
              id={`studio-compare-model-${index}`}
              data-row-id={model.rowId}
              aria-pressed={selected.includes(index)}
              disabled={Boolean(selection.issue)}
              style={{ ...pill(selected.includes(index), tokens), maxWidth: "100%", overflowWrap: "anywhere" }}
              onClick={() => setNotice(selection.toggle(index))}
            >
              {labels[index]}
            </button>
          ))}
        </div>
      </div>}
      {sample && !selection.canExport && <p>{selection.issue ?? "请在作品中先选至少两项可对比的模型。"}</p>}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
          gap: 12,
        }}
      >
        {chosen.map(({ model, index }) => {
          const delta = Math.abs(model.score - best);
          const percent = relativeScorePercent(metric, best, model.score);
          return (
            <article
              key={model.rowId}
              data-testid="studio-multi-card" data-row-id={model.rowId}
              style={{
                border: `1px solid ${tokens.border}`,
                borderRadius: 12,
                padding: 16,
                background: tokens.surface,
                minWidth: 0,
              }}
            >
              <div style={{ display: "flex", gap: 7, alignItems: "center" }}>
                <span>#{ranks.get(model.score)}</span>
                <ModelAttributionMark model={model} size={22} />
                <strong style={{ minWidth: 0, overflowWrap: "anywhere" }}>{labels[index]}</strong>
              </div>
              <small style={{ color: tokens.muted }}>{metric}</small>
              <div style={{ fontSize: 30, fontWeight: 750, fontVariantNumeric: "tabular-nums" }}>
                {formatLabel(model.score)}
              </div>
              <small>
                {delta === 0
                  ? "领先"
                  : `距最优差 ${formatDifference(delta)}${percent === null ? "" : `（相对差值 ${formatScorePercent(percent)}）`}`}
              </small>
              <div
                style={{
                  height: 6,
                  background: tokens.subtleSurface,
                  borderRadius: tokens.barRadius,
                  margin: "12px 0",
                }}
              >
                <div
                  style={{
                    marginLeft: `${Math.min(position(0), position(model.score))}%`,
                    width: `${Math.abs(position(model.score) - position(0))}%`,
                    height: "100%",
                    background: model.color,
                    borderRadius: model.score < 0 ? `${tokens.barRadius}px 0 0 ${tokens.barRadius}px` : `0 ${tokens.barRadius}px ${tokens.barRadius}px 0`,
                  }}
                />
              </div>
              <div>
                {costLabel}: {formatSecondaryValue(model.cost, costLabel)}
              </div>
              <div>
                {ratioLabel}:{" "}
                {model.cost !== null && cheapest !== null && cheapest > 0
                  ? `${(model.cost / cheapest).toFixed(2)}×`
                  : "—"}
              </div>
              {sortDirection === "desc" && unit && <div>
                单位{kind === "currency" ? "成本" : kind === "token" ? "用量" : "副轴值"}得分:{" "}
                {formatSecondaryEfficiency(model.score, model.cost, unit)}
              </div>}
              <small>
                {model.publicApi === null ? "API 未知" : model.publicApi ? "公开 API" : "无公开 API"}
              </small>
            </article>
          );
        })}
      </div>
    </div>
  );
}

type ProviderSummary = { provider: string; bestScore: number; avgScore: number; modelCount: number; bestModelName: string; avgCost: number | null };
function aggregate(models: readonly RankedModel[], sortDirection: SortDirection): ProviderSummary[] {
  const labels = chartLabelsFor(models);
  const providers = [...new Set(models.map(model => model.provider))];
  return providers.map((provider) => {
    const rows = models.filter((model) => model.provider === provider);
    const best = rows.reduce((a, b) => compareMetric(b.score, a.score, sortDirection) < 0 ? b : a);
    const costs = rows.flatMap((row) => row.cost === null ? [] : [row.cost]);
    return {
      provider,
      bestScore: best.score,
      avgScore: meanScore(rows),
      modelCount: rows.length,
      bestModelName: labels[models.indexOf(best)].full,
      avgCost: costs.length ? costs.reduce((sum, cost) => sum + cost, 0) / costs.length : null,
    };
  });
}

export function ProviderAggregateView({ models, metric, formatLabel, customColors, dark, figureStyle, sortDirection, costLabel, sort, setSort }:
  Common & { sortDirection: SortDirection; costLabel: string | undefined; sort: ProviderSort; setSort: (key: ProviderSort) => void }) {
  const sample = useStylePreview();
  const tokens = figureSurface(dark, figureStyle);
  const rows = aggregate(models, sortDirection).sort((a, b) =>
    compareMetric(a[sort], b[sort], sort === "modelCount" ? "desc" : sortDirection) || a.provider.localeCompare(b.provider));
  const barValue = (row: ProviderSummary) => row[sort];
  const position = scoreScale(rows.map(barValue));
  return <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}>
    {!sample && <div data-export-exclude="true" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
      {(Object.keys(providerSortOptions) as ProviderSort[]).map(id =>
        <button key={id} id={`studio-provider-${id}`} type="button" aria-pressed={sort === id} style={pill(sort === id, tokens)} onClick={() => setSort(id)}>
          {providerSortOptions[id]}
        </button>
      )}
    </div>}
    <p id={sample ? undefined : "studio-provider-caption"} style={{ color: tokens.muted, fontSize: 12 }}>按{providerSortOptions[sort]}{sort !== "modelCount" && sortDirection === "asc" ? "从低到高" : "从高到低"}排列</p>
    <div style={{ overflowX: "auto" }}>
      <div style={{ minWidth: 500 }}>{rows.map((row) => (
        <div key={row.provider} style={{ display: "grid", gridTemplateColumns: "minmax(150px, 1fr) minmax(160px, 2fr) 72px", overflowWrap: "anywhere",
          gap: 12, alignItems: "center", padding: "12px 0", borderBottom: `1px solid ${tokens.border}` }}>
          <div>
            <strong style={{ display: "flex", alignItems: "center", gap: 7 }}><ProviderMark provider={row.provider} size={22} />{row.provider}</strong>
            <small style={{ color: tokens.muted }}>最佳：{row.bestModelName} · {costLabel ? `平均 ${costLabel}` : "平均成本"} {formatSecondaryValue(row.avgCost, costLabel)}</small>
          </div>
          <div>
            <div style={{ height: 8, borderRadius: tokens.barRadius, background: tokens.subtleSurface }}>
              <div style={{ marginLeft: `${Math.min(position(0), position(barValue(row)))}%`, width: `${Math.abs(position(barValue(row)) - position(0))}%`,
                boxShadow: dark ? `inset 0 0 0 1px ${tokens.muted}` : undefined, height: "100%",
                borderRadius: barValue(row) < 0 ? `${tokens.barRadius}px 0 0 ${tokens.barRadius}px` : `0 ${tokens.barRadius}px ${tokens.barRadius}px 0`,
                background: colorFor(row.provider, customColors) }} />
            </div>
            <small>{metric} · 最优 {formatLabel(row.bestScore)} / 平均 {formatLabel(row.avgScore)}</small>
          </div>
          <strong style={{ textAlign: "right" }}>{row.modelCount} 个</strong>
        </div>
      ))}</div>
    </div>
  </div>;
}
