"use client";

import { chartSurfaceTokens } from "./chart-theme";

import { useState, type CSSProperties } from "react";
import { useRowSelection } from "./use-row-selection";
import { ProviderMark } from "./chart-tooltip";
import { ModelAttributionMark } from "./model-attribution-mark";
import { compareMetric, competitionRanks, formatSecondaryEfficiency, formatSecondaryValue, secondaryMeasure, providerBrand, scoreScale, type RankedModel, type SortDirection } from "./model-ranking";

type Common = { models: readonly RankedModel[]; metric: string; formatLabel: (value: number) => string; customColors: Record<string, string>; dark: boolean };
const colorFor = (provider: string, colors: Record<string, string>) => colors[provider] ?? providerBrand(provider).color;

type StudioChartProps = {
  models: readonly (RankedModel & { color: string })[];
  metric: string;
  formatLabel: (value: number) => string;
  dark: boolean;
};
const pill = (active: boolean, tokens: ReturnType<typeof chartSurfaceTokens>): CSSProperties => ({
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
  dark,
  highlightNames,
  referenceLine,
}: StudioChartProps & {
  highlightNames: readonly string[];
  referenceLine: { value: number; label: string } | null;
}) {
  const tokens = chartSurfaceTokens(dark);
  const position = scoreScale([...models.map(model => model.score), referenceLine?.value ?? 0]);
  return (
    <div aria-label={`${metric} 排名`} style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums", overflowX: "auto" }}>
      <div style={{ minWidth: 560 }}>
        {models.map((model, index) => {
          const color = model.color;
          const highlighted = highlightNames.includes(model.name);
          return (
            <div
              key={`${model.provider}-${model.name}-${index}`}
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
                #{index + 1}
              </span>
              <span style={{ display: "flex", gap: 7, alignItems: "center", minWidth: 0 }}>
                <ModelAttributionMark model={model} size={20} />
                <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {model.name}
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
                    border: `1px solid ${tokens.surface}`,
                  }}
                />
              </span>
              <strong style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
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
  dark,
  sortDirection,
}: StudioChartProps & { costLabel: string; sortDirection: SortDirection }) {
  const tokens = chartSurfaceTokens(dark);
  const [selected, setSelected] = useRowSelection(models.length, 4, 2);
  const chosen = selected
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
      <div data-export-exclude="true" style={{ display: "flex", gap: 7, flexWrap: "wrap", marginBottom: 16 }}>
        {models.map((model, index) => (
          <button
            key={`${model.provider}-${model.name}-${index}`}
            type="button"
            id={`studio-compare-model-${index}`}
            aria-pressed={selected.includes(index)}
            style={pill(selected.includes(index), tokens)}
            onClick={() =>
              setSelected((current) =>
                current.includes(index)
                  ? current.length > 2
                    ? current.filter((value) => value !== index)
                    : current
                  : current.length < 6
                    ? [...current, index]
                    : current,
              )
            }
          >
            {model.name}
          </button>
        ))}
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
          gap: 12,
        }}
      >
        {chosen.map(({ model, index }) => {
          const delta = Math.abs(model.score - best);
          return (
            <article
              key={`${model.provider}-${model.name}-${index}`}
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
                <strong>{model.name}</strong>
              </div>
              <small style={{ color: tokens.muted }}>{metric}</small>
              <div style={{ fontSize: 30, fontWeight: 750, fontVariantNumeric: "tabular-nums" }}>
                {formatLabel(model.score)}
              </div>
              <small>
                {delta === 0
                  ? "领先"
                  : `距最优差 ${formatLabel(delta)}${best === 0 ? "" : `（${((delta / Math.abs(best)) * 100).toFixed(1)}%）`}`}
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
  const providers = [...new Set(models.map(model => model.provider))];
  return providers.map((provider) => {
    const rows = models.filter((model) => model.provider === provider);
    const best = rows.reduce((a, b) => compareMetric(b.score, a.score, sortDirection) < 0 ? b : a);
    const costs = rows.flatMap((row) => row.cost === null ? [] : [row.cost]);
    return {
      provider,
      bestScore: best.score,
      avgScore: rows.reduce((sum, row) => sum + row.score, 0) / rows.length,
      modelCount: rows.length,
      bestModelName: best.name,
      avgCost: costs.length ? costs.reduce((sum, cost) => sum + cost, 0) / costs.length : null,
    };
  });
}

export function ProviderAggregateView({ models, metric, formatLabel, customColors, dark, sortDirection, costLabel }:
  Common & { sortDirection: SortDirection; costLabel: string | undefined }) {
  const tokens = chartSurfaceTokens(dark);
  const [sort, setSort] = useState<"bestScore" | "avgScore" | "modelCount">("bestScore");
  const rows = aggregate(models, sortDirection).sort((a, b) =>
    compareMetric(a[sort], b[sort], sort === "modelCount" ? "desc" : sortDirection) || a.provider.localeCompare(b.provider));
  const barValue = (row: ProviderSummary) => row[sort];
  const position = scoreScale(rows.map(barValue));
  return <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}>
    <div data-export-exclude="true" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
      {([["bestScore", "最优值"], ["avgScore", "平均值"], ["modelCount", "上榜数量"]] as const).map(([id, label]) =>
        <button key={id} type="button" aria-pressed={sort === id} style={pill(sort === id, tokens)} onClick={() => setSort(id)}>{label}</button>
      )}
    </div>
    <div style={{ overflowX: "auto" }}>
      <div style={{ minWidth: 500 }}>{rows.map((row) => (
        <div key={row.provider} style={{ display: "grid", gridTemplateColumns: "minmax(150px, 1fr) minmax(160px, 2fr) 72px",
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
