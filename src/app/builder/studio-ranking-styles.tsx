"use client";

import { chartSurfaceTokens } from "./chart-theme";

import { Crown } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { ProviderMark } from "./chart-tooltip";
import { resolveModelColor } from "./color-palette";
import { compareMetric, competitionRanks, type RankedModel, type SortDirection } from "./model-ranking";
import styles from "./builder.module.css";

interface RankingProps {
  models: readonly RankedModel[];
  metric: string;
  formatLabel: (value: number) => string;
  customColors: Record<string, string>;
  dark: boolean;
  highlightNames: readonly string[];
  sortDirection: SortDirection;
}

function rankedRows({ models, customColors, dark, highlightNames, sortDirection }: RankingProps) {
  const occurrences = new Map<string, number>();
  const ranks = competitionRanks(models, sortDirection);
  return models.map((model: RankedModel & { color?: string }, index) => {
    const identity = JSON.stringify([model.provider, model.name]);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    return {
      ...model,
      rank: ranks.get(model.score)!,
      key: JSON.stringify([identity, occurrence]),
      color: model.color ?? resolveModelColor(model, index, "provider", {}, customColors, highlightNames, dark),
      highlighted: highlightNames.includes(model.name),
    };
  }).sort((a, b) => compareMetric(a.score, b.score, sortDirection));
}

type Row = ReturnType<typeof rankedRows>[number];
const chartStyle: CSSProperties = { fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" };
const caption: CSSProperties = { fontSize: 12, marginBottom: 12 };
const tiers = [
  { label: "S", color: "#ef4444", threshold: 0.85 },
  { label: "A", color: "#f97316", threshold: 0.65 },
  { label: "B", color: "#eab308", threshold: 0.45 },
  { label: "C", color: "#10b981", threshold: 0.25 },
  { label: "D", color: null, threshold: 0 },
] as const;

function ModelName({ row }: { row: Row }) {
  return <strong>{row.highlighted && <span aria-label="重点模型">★ </span>}{row.name}</strong>;
}

export function TierListRankingView(props: RankingProps) {
  const [mode, setMode] = useState<"spread" | "rank">("spread");
  const tokens = chartSurfaceTokens(props.dark);
  const rows = rankedRows(props);
  if (!rows.length) return <p>暂无排名数据</p>;
  const worst = rows[rows.length - 1].score;
  const spread = Math.abs(rows[0].score - worst);
  const bins = mode === "rank" ? tiers.slice(0, 4) : tiers;
  const groups = rows.map((row) => {
    const normalized = spread === 0 ? 1 : Math.abs(row.score - worst) / spread;
    const bin = mode === "spread" ? tiers.findIndex(tier => normalized >= tier.threshold)
      : Math.floor((row.rank - 1) * Math.min(4, rows.length) / rows.length);
    return { row, bin };
  });
  return <section data-testid="studio-tier-list" aria-label="梯队榜" style={{ ...chartStyle, color: tokens.ink }}>
    <div data-export-exclude="true" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {([["spread", "按分差自动分档"], ["rank", "按名次均分 4 档"]] as const).map(([value, label]) =>
        <button key={value} id={`studio-tier-${value}`} type="button" className={styles.chipBtn} aria-pressed={mode === value}
          style={{ border: `1px solid ${tokens.border}`, background: tokens.surface, color: tokens.ink, borderRadius: 6, fontSize: 12, fontWeight: mode === value ? 750 : 400 }} onClick={() => setMode(value)}>{label}</button>)}
    </div>
    <p style={{ ...caption, color: tokens.muted }}>{props.metric} · {mode === "rank" ? "按名次均分四档" : "按最高分与最低分之间的分差分档"}</p>
    {bins.map((tier, i) => {
      const members = groups.filter(item => item.bin === i);
      return <div key={tier.label} style={{ display: "flex", alignItems: "center", gap: 12, borderTop: `1px solid ${tokens.border}`, padding: "10px 0" }}>
        <strong style={{ flex: "0 0 48px", height: 48, display: "grid", placeItems: "center", background: tier.color ?? tokens.muted,
          color: i === 4 ? "white" : "#190e08", fontSize: 30, lineHeight: 1, borderRadius: 4 }}>{tier.label}</strong>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, minWidth: 0 }}>
          {members.map(({ row }) => <div key={row.key} style={{ display: "flex", alignItems: "center", maxWidth: "100%", gap: 6,
            border: `1px solid ${tokens.border}`, borderLeft: `4px solid ${row.color}`, borderRadius: 5, padding: "5px 7px",
            boxShadow: row.highlighted ? `0 0 6px ${row.color}` : undefined }}>
            <ProviderMark provider={row.provider} modelName={row.name} size={18} /><ModelName row={row} />
            <span style={{ borderRadius: 10, background: tokens.subtleSurface, padding: "1px 6px", fontSize: 12 }}>{props.formatLabel(row.score)}</span>
          </div>)}
          {!members.length && <span style={{ color: tokens.muted }}>—</span>}
        </div>
      </div>;
    })}
  </section>;
}

export function PodiumLeaderboardView(props: RankingProps) {
  const tokens = chartSurfaceTokens(props.dark);
  const rows = rankedRows(props);
  if (!rows.length) return <p>暂无排名数据</p>;
  const medals = [
    { name: "金", height: 44, surface: "rgba(217, 119, 6, 0.12)", ink: props.dark ? "#fde68a" : "#92400e" },
    { name: "银", height: 30, surface: tokens.subtleSurface, ink: tokens.inkSecondary },
    { name: "铜", height: 20, surface: "rgba(194, 65, 12, 0.10)", ink: props.dark ? "#fdba74" : "#9a3412" },
  ];
  const podiumRows = rows.filter((row) => row.rank <= medals.length);
  const order = podiumRows.every((row, i) => row.rank === i + 1)
    ? [1, 0, 2].flatMap((index) => podiumRows[index] ? [podiumRows[index]] : [])
    : podiumRows;
  return <section data-testid="studio-podium" aria-label="领奖台排名" style={{ ...chartStyle, color: tokens.ink }}>
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(3, order.length)}, minmax(0, 1fr))`, alignItems: "end", gap: 8, textAlign: "center" }}>
      {order.map(row => {
        const medal = medals[row.rank - 1];
        return <div key={row.key} data-testid={`studio-podium-place-${row.rank}`} style={{ background: tokens.surface, border: `1px solid ${tokens.border}`, borderTop: `3px solid ${row.color}`,
          borderRadius: 10, overflow: "hidden", boxShadow: props.dark ? undefined : "0 2px 6px rgba(15, 23, 42, 0.08)" }}>
          <div style={{ display: "grid", justifyItems: "center", gap: 5, padding: "12px 4px" }}>
            {row.rank === 1 && <Crown size={22} color="#d97706" aria-label="冠军" />}
            <ProviderMark provider={row.provider} modelName={row.name} size={26} /><ModelName row={row} />
            <small style={{ color: tokens.muted }}>{row.provider}</small>
            <strong aria-label={props.metric} style={{ fontSize: "clamp(18px, 2.6vw, 34px)", lineHeight: 1.2 }}>{props.formatLabel(row.score)}</strong>
          </div>
          <div aria-label={`${medal.name}牌`} style={{ height: medal.height, background: medal.surface, color: medal.ink,
            display: "grid", placeItems: "center" }}>
            <b style={{ background: tokens.surface, border: `1px solid ${tokens.border}`, borderRadius: 999, paddingInline: 8, fontSize: 12, lineHeight: "16px" }}>#{row.rank}</b>
          </div>
        </div>;
      })}
    </div>
    {rows.slice(podiumRows.length).map((row) => <div key={row.key} style={{ display: "grid", gridTemplateColumns: "3ch 20px minmax(0,1fr) auto",
      alignItems: "center", gap: 8, padding: "9px 0", borderBottom: `1px solid ${tokens.border}` }}>
      <small>#{row.rank}</small><ProviderMark provider={row.provider} modelName={row.name} size={20} /><ModelName row={row} />
      <strong style={{ borderRight: `3px solid ${row.color}`, paddingRight: 8 }}>{props.formatLabel(row.score)}</strong>
    </div>)}
  </section>;
}

const plotRow: CSSProperties = { display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(0, 6fr) minmax(0, 2fr)",
  columnGap: 12, alignItems: "center", minHeight: 38 };
const relativePercent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2, signDisplay: "exceptZero" });

export function GapToLeaderRankingView(props: RankingProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const tokens = chartSurfaceTokens(props.dark);
  const rows = rankedRows(props);
  if (!rows.length) return <p>暂无排名数据</p>;
  const anchor = rows.find(row => row.key === selected) ?? rows[0];
  const extent = Math.max(Math.abs(rows[0].score - anchor.score), Math.abs(anchor.score - rows[rows.length - 1].score));
  return <section aria-label="距基准差距" style={{ ...chartStyle, color: tokens.ink }}>
    <select id="studio-gap-anchor" aria-label="选择基准模型" data-export-exclude="true" className={styles.boardSelect}
      style={{ border: `1px solid ${tokens.border}`, background: tokens.surface, color: tokens.ink, borderRadius: 6, fontSize: 12, maxWidth: "100%" }} value={anchor.key} onChange={event => setSelected(event.target.value)}>
      {rows.map((row, i) => <option key={row.key} value={row.key}>#{i + 1} {row.name} · {row.provider}</option>)}
    </select>
    <p style={{ ...caption, color: tokens.muted }}>{props.metric} · 基准 {anchor.name}（{props.formatLabel(anchor.score)}） · 正值表示领先{anchor.score === 0 && " · 零基准无法计算百分比"}</p>
    {rows.map(row => {
      const gap = compareMetric(anchor.score, row.score, props.sortDirection);
      const width = extent === 0 ? 0 : 50 * Math.abs(gap) / extent;
      const color = gap === 0 ? tokens.muted : gap > 0 ? tokens.positive : tokens.negative;
      return <div key={row.key} style={{ ...plotRow, borderTop: `1px solid ${tokens.border}` }}>
        <div style={{ borderLeft: `3px solid ${row.color}`, paddingLeft: 7 }}><ModelName row={row} /></div>
        <div style={{ position: "relative", alignSelf: "stretch" }}>
          <span style={{ position: "absolute", inset: "0 auto 0 50%", borderLeft: `1px solid ${tokens.baseline}` }} />
          <span style={{ position: "absolute", top: "calc(50% - 4px)", left: `${gap < 0 ? 50 - width : 50}%`,
            width: `${width}%`, height: 8, background: color, borderRadius: gap < 0 ? `${tokens.barRadius}px 0 0 ${tokens.barRadius}px` : `0 ${tokens.barRadius}px ${tokens.barRadius}px 0` }} />
        </div>
        <div style={{ textAlign: "right", color, paddingBlock: 4 }}>
          <strong>{row.key === anchor.key ? "0 (基准)" : `${gap > 0 ? "+" : ""}${props.formatLabel(gap)}`}</strong>
          {row.key !== anchor.key && <small style={{ display: "block" }}>{anchor.score === 0 ? "—" : relativePercent.format(gap / Math.abs(anchor.score))}</small>}
        </div>
      </div>;
    })}
  </section>;
}

export function ClevelandDotRankingView(props: RankingProps & { referenceLine: { value: number; label: string } | null }) {
  const tokens = chartSurfaceTokens(props.dark);
  const rows = rankedRows(props);
  if (!rows.length) return <p>暂无排名数据</p>;
  const reference = props.referenceLine;
  const low = Math.min(rows[0].score, rows[rows.length - 1].score, reference?.value ?? Infinity);
  const high = Math.max(rows[0].score, rows[rows.length - 1].score, reference?.value ?? -Infinity);
  const position = (value: number) => high === low ? 50 : 100 * ((value - low) / (high - low));
  const ticks = high === low ? [low] : [low, low / 2 + high / 2, high];
  return <section aria-label="圆点排名" style={{ ...chartStyle, color: tokens.ink }}>
    <p style={{ ...caption, color: tokens.muted }}>{props.metric}{reference && ` · 虚线：${reference.label}（${props.formatLabel(reference.value)}）`}</p>
    {rows.map(row => <div key={row.key} style={plotRow}>
      <ModelName row={row} />
      <div style={{ position: "relative", alignSelf: "stretch" }}>
        <span style={{ position: "absolute", inset: "50% 0 auto", borderTop: `1px dashed ${tokens.grid}` }} />
        {reference && <span style={{ position: "absolute", top: 0, bottom: 0, left: `${position(reference.value)}%`, borderLeft: `1px dashed ${tokens.frontier}` }} />}
        <span style={{ position: "absolute", left: `${position(row.score)}%`, top: "50%", transform: "translate(-50%,-50%)",
          width: 10, height: 10, borderRadius: "50%", background: row.color, border: `1px solid ${tokens.baseline}`,
          outline: row.highlighted ? `2px solid ${tokens.ink}` : undefined, outlineOffset: 2 }} />
      </div>
      <strong style={{ textAlign: "right" }}>{props.formatLabel(row.score)}</strong>
    </div>)}
    <div style={plotRow}><div style={{ gridColumn: 2, display: "flex", justifyContent: ticks.length === 1 ? "center" : "space-between",
      borderTop: `1px solid ${tokens.baseline}`, paddingTop: 5, fontSize: 11.5, color: tokens.muted }}>
      {ticks.map((tick, i) => <span key={i}>{props.formatLabel(tick)}</span>)}
    </div></div>
  </section>;
}
