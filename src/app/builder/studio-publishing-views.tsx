"use client";

import { modelBrand } from "./model-brand";
import { chartSurfaceTokens } from "./chart-theme";

import { Rectangle } from "recharts";
import { useState } from "react";
import type { MetricChartSpec } from "./chart-library/chart-spec";
import { ModelAttributionMark } from "./model-attribution-mark";
import { competitionRanks, type RankedModel, type SortDirection } from "./model-ranking";
import { normalizeColumn } from "./weighted-ranking";
import styles from "./builder.module.css";

interface WaterfallProps {
  spec: MetricChartSpec;
  dark: boolean;
  rowColors: readonly string[];
  weights: readonly number[];
}

function sharedContributions(spec: MetricChartSpec, weights: readonly number[], a: number, b: number) {
  const shared = spec.measures.flatMap((measure, index) => {
    const weight = weights[index];
    if (!(weight > 0) || spec.rows[a].values[index] == null || spec.rows[b].values[index] == null) return [];
    const normalized = normalizeColumn(spec.rows, index, measure.better);
    const start = normalized[a];
    const end = normalized[b];
    return start === null || end === null ? [] : [{ label: measure.label, weight, start, end }];
  });
  const denominator = shared.reduce((sum, item) => sum + item.weight, 0);
  return shared.map(({ label, weight, start, end }) => ({
    label, start: start * 100 * weight / denominator, delta: (end - start) * 100 * weight / denominator,
  }));
}

function signed(value: number): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
}

export function MatrixWaterfallDeltaView({ spec, dark, rowColors, weights }: WaterfallProps) {
  const tokens = chartSurfaceTokens(dark);
  const [selection, setSelection] = useState<readonly [number, number]>([0, 1]);
  if (spec.rows.length < 2) return <p className={styles.empty}>请添加至少两个模型以比较逐项贡献。</p>;
  const a = selection[0] < spec.rows.length ? selection[0] : 0;
  const b = selection[1] < spec.rows.length && selection[1] !== a ? selection[1] : a === 0 ? 1 : 0;
  const parts = sharedContributions(spec, weights, a, b);
  const totalA = parts.reduce((sum, part) => sum + part.start, 0);
  const steps: { label: string; start: number; end: number; value: string; color: string }[] = [];
  let running = totalA;
  for (const { label, delta } of parts) {
    const start = running;
    running += delta;
    steps.push({ label, start, end: running, value: signed(delta), color: delta === 0 ? tokens.muted : delta > 0 ? tokens.positive : tokens.negative });
  }
  const bars = [
    { label: spec.rows[a].name, start: 0, end: totalA, value: totalA.toFixed(1), color: rowColors[a] },
    ...steps,
    { label: spec.rows[b].name, start: 0, end: running, value: running.toFixed(1), color: rowColors[b] },
  ];
  const byDelta = [...parts].sort((left, right) => right.delta - left.delta);
  const gain = byDelta[0];
  const drag = byDelta.at(-1);
  const spacing = Math.max(92, ...parts.map(({ label }) =>
    Array.from(label).reduce((pixels, char) => pixels + (char.charCodeAt(0) < 128 ? 8 : 14), 18)));
  const width = 48 + bars.length * spacing;
  const y = (value: number) => 192 - value * 1.52;
  return <figure style={{ margin: 0, fontVariantNumeric: "tabular-nums", color: tokens.ink }}>
    <div data-export-exclude="true" style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
      {(["基准模型 A", "对比模型 B"] as const).map((label, role) => (
        <label key={label}>{label} <select id={role === 0 ? "studio-waterfall-a" : "studio-waterfall-b"}
          className={styles.boardSelect} style={{ border: `1px solid ${tokens.border}`, background: tokens.surface, color: tokens.ink, borderRadius: 6, fontSize: 12 }} data-export-exclude="true" value={role === 0 ? a : b}
          onChange={event => {
            const index = Number(event.target.value);
            setSelection(role === 0 ? [index, index === b ? a : b] : [index === a ? b : a, index]);
          }}>
          {spec.rows.map((row, index) => <option key={index} value={index}>{row.name}</option>)}
        </select></label>
      ))}
    </div>
    <strong>逐项贡献瀑布图 · {spec.rows[a].name} → {spec.rows[b].name}</strong>
    {parts.length === 0 ? <p className={styles.empty}>没有双方均有数值且权重大于零的基准。</p> : <>
      <p style={{ color: tokens.muted, fontSize: 12 }}>共同基准 {parts.length} 项 · 按全列范围归一化，加权总分 0–100</p>
      <div style={{ overflowX: "auto" }}>
        <svg width="100%" viewBox={`0 0 ${width} 234`} style={{ minWidth: width, display: "block" }}
          role="img" aria-label="逐项贡献瀑布图" fontSize={12}>
          {[0, 25, 50, 75, 100].map(tick => <g key={tick}>
            <line x1={34} x2={width - 8} y1={y(tick)} y2={y(tick)} stroke={tokens.grid} strokeDasharray={tokens.gridDash} />
            <text x={28} y={y(tick) + 4} fill={tokens.muted} fontSize={11.5} textAnchor="end">{tick}</text>
          </g>)}
          {bars.map((bar, index) => {
            const x = 40 + (index + 0.5) * spacing;
            const top = y(Math.max(bar.start, bar.end));
            const height = Math.max(1.5, Math.abs(y(bar.start) - y(bar.end)));
            return <g key={index}>
              <title>{bar.label} · {bar.value}</title>
              {index < bars.length - 1 && <line x1={x + 23} x2={x + spacing - 23} y1={y(bar.end)} y2={y(bar.end)} stroke={tokens.muted} strokeDasharray={tokens.gridDash} />}
              <Rectangle x={x - 23} y={top} width={46} height={height} fill={bar.color} radius={[tokens.barRadius, tokens.barRadius, 0, 0]} stroke={dark ? tokens.muted : "none"} strokeWidth={0.6} />
              <text x={x} y={top - 7} fill={tokens.ink} textAnchor="middle" fontWeight={650}>{bar.value}</text>
              <text x={x} y={214} fill={tokens.muted} fontSize={11.5} textAnchor="middle">
                {index === 0 ? "A · 总分" : index === bars.length - 1 ? "B · 总分" : bar.label}
              </text>
            </g>;
          })}
        </svg>
      </div>
      <figcaption style={{ fontSize: 13, color: tokens.muted }}>
        最大增益：{gain.delta > 0 ? `${gain.label}（${signed(gain.delta)}）` : "无"} · 最大拖累：{drag && drag.delta < 0 ? `${drag.label}（${signed(drag.delta)}）` : "无"}
      </figcaption>
    </>}
  </figure>;
}

interface WhiskerProps {
  models: readonly RankedModel[];
  metric: string;
  formatLabel: (value: number) => string;
  customColors: Record<string, string>;
  dark: boolean;
  highlightNames: readonly string[];
}

function currentInterval(model: RankedModel): [number, number] | null {
  if (model.ci === undefined) return null;
  const origin = model.originalMeasurement;
  if (origin && origin.score === model.score && origin.low !== undefined && origin.high !== undefined) return [origin.low, origin.high];
  return [model.score - model.ci, model.score + model.ci];
}

export function SingleCiWhiskerView({ models, metric, formatLabel, customColors, dark, highlightNames, sortDirection }: WhiskerProps & { sortDirection: SortDirection }) {
  const tokens = chartSurfaceTokens(dark);
  if (!models.length) return <p className={styles.empty}>请添加模型以绘制置信区间。</p>;
  const ranks = competitionRanks(models, sortDirection);
  const leader = models.find(model => ranks.get(model.score) === 1)!;
  const leaderInterval = currentInterval(leader);
  const intervals = models.map(currentInterval);
  const low = Math.min(...models.map((model, i) => Math.min(model.score, intervals[i]?.[0] ?? model.score)));
  const high = Math.max(...models.map((model, i) => Math.max(model.score, intervals[i]?.[1] ?? model.score)));
  const position = (value: number) => high === low ? 50 : 4 + (value - low) / (high - low) * 92;
  return <figure style={{ margin: 0, fontVariantNumeric: "tabular-nums", color: tokens.ink }}>
    <strong>置信区间误差棒榜 · {metric}</strong>
    <figcaption style={{ margin: "6px 0 16px", fontSize: 12, color: tokens.muted }}>
      圆点为得分，端线为置信区间{leader.ci != null && "；与 #1 区间重叠的行以底色标出 #1 区间"}。
    </figcaption>
    <div style={{ overflowX: "auto" }}>
      <div style={{ minWidth: 490, fontVariantNumeric: "tabular-nums" }}>
        {models.map((model, index) => {
          const { score, ci } = model;
          const interval = intervals[index];
          const overlaps = interval && leaderInterval && interval[0] <= leaderInterval[1] && interval[1] >= leaderInterval[0];
          const color = "color" in model && typeof model.color === "string" ? model.color : customColors[model.provider] ?? modelBrand(model).color;
          const center = position(score);
          const left = position(interval?.[0] ?? score);
          const right = position(interval?.[1] ?? score);
          return <div key={model.rowId ?? index} data-testid="studio-ci-row" data-row-id={model.rowId} style={{ display: "grid", gridTemplateColumns: "3ch minmax(110px, 1.1fr) minmax(160px, 2fr) minmax(90px, .8fr)", gap: 8, alignItems: "center", borderBottom: `1px solid ${tokens.border}`, minHeight: 46 }}>
            <small data-testid="studio-ci-rank" style={{ color: tokens.muted }}>#{ranks.get(score)}</small>
            <span style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: highlightNames.includes(model.name) ? 750 : 500, overflowWrap: "anywhere" }}>
              <ModelAttributionMark model={model} size={18} />{model.name}
            </span>
            <div style={{ position: "relative", alignSelf: "stretch" }}>
              {overlaps && leaderInterval && <span style={{ position: "absolute", insetBlock: 0, left: `${position(leaderInterval[0])}%`, width: `${position(leaderInterval[1]) - position(leaderInterval[0])}%`, minWidth: 2, background: tokens.focusArea }} />}
              <span style={{ position: "absolute", top: "50%", width: "100%", height: 1, background: tokens.baseline }} />
              {ci != null && <span data-testid="studio-ci-whisker" style={{ position: "absolute", top: "50%", left: `${left}%`, width: `${right - left}%`, height: 10, transform: "translateY(-50%)", borderInline: `2px solid ${tokens.muted}` }}>
                <span style={{ position: "absolute", top: 4, width: "100%", height: 2, background: tokens.muted }} />
              </span>}
              <span style={{ position: "absolute", top: "50%", left: `${center}%`, transform: "translate(-50%, -50%)", width: 10, height: 10, borderRadius: "50%", background: color, border: `1px solid ${tokens.muted}` }} />
            </div>
            <div style={{ textAlign: "right", paddingBlock: 6 }}>
              <strong>{formatLabel(score)}{ci != null && ` ± ${formatLabel(ci)}`}</strong>
              <div style={{ color: tokens.muted, fontSize: 11 }}>{ci == null && <span>无 CI </span>}
                {model.votes != null && <span style={{ border: `1px solid ${tokens.border}`, borderRadius: 8, padding: "0 5px" }}>{model.votes.toLocaleString("zh-CN")} 票</span>}
              </div>
            </div>
          </div>;
        })}
      </div>
    </div>
  </figure>;
}
