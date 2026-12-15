"use client";

import { useStylePreview } from "./chart-library/chart-preview";

import { measureFigureValues } from "./figure-bounds";
import { figureEdge, figureInk, figureSurface, insetEdge } from "./figure-paint";
import { paintValue, type FigureStyle } from "../../shared/figure-style";
import { ChoiceSelect } from "./choice-select";

import { Crown } from "lucide-react";
import type { CSSProperties } from "react";
import type { TierMode } from "../../shared/ranking-presentation";
import { chartLabelsFor, withProvider } from "./_leaderboards/ranking-chart-labels";
import { ModelAttributionMark } from "./model-attribution-mark";
import { resolveModelColor } from "./color-palette";
import { compareMetric, competitionRanks, formatScore, relativeScorePercent, type RankedModel, type SortDirection } from "./model-ranking";
import styles from "./builder.module.css";
import plot from "./ranking-plots.module.css";

interface RankingProps {
  models: readonly RankedModel[];
  metric: string;
  formatLabel: (value: number) => string;
  customColors: Record<string, string>;
  dark: boolean;
  figureStyle?: FigureStyle;
  highlightIds: readonly string[];
  sortDirection: SortDirection;
}

function rankedRows({ models, customColors, dark, highlightIds, sortDirection }: RankingProps) {
  const labels = chartLabelsFor(models);
  const ranks = competitionRanks(models, sortDirection);
  return models.map((model: RankedModel & { color?: string }, index) => {
    return {
      ...model,
      rank: ranks.get(model.score)!,
      key: model.rowId ?? String(index),
      label: labels[index].full,
      option: withProvider(labels[index], model.provider),
      color: model.color ?? resolveModelColor(model, index, "provider", {}, customColors, highlightIds, dark),
      highlighted: highlightIds.includes(model.rowId ?? ""),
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

function ModelName({ row, weight }: { row: Row; weight?: number }) {
  return <strong style={weight ? { fontWeight: weight } : undefined}>{row.highlighted && <span aria-label="重点模型">★ </span>}{row.label}</strong>;
}

export function TierListRankingView(props: RankingProps & { mode: TierMode; change: (mode: TierMode) => void }) {
  const sample = useStylePreview();
  const { mode } = props;
  const tokens = figureSurface(props.dark, props.figureStyle);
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
    {!sample && <div data-export-exclude="true" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {([["spread", "按分差自动分档"], ["rank", "按名次均分 4 档"]] as const).map(([value, label]) =>
        <button key={value} id={`studio-tier-${value}`} type="button" className={styles.chipBtn} aria-pressed={mode === value}
          style={{ border: `1px solid ${tokens.border}`, background: tokens.surface, color: tokens.ink, borderRadius: 6, fontSize: 12, fontWeight: mode === value ? 750 : 400 }} onClick={() => props.change(value)}>{label}</button>)}
    </div>}
    <p style={{ ...caption, color: tokens.muted }}>{props.metric} · {mode === "rank" ? "按名次均分四档" : "按最高分与最低分之间的分差分档"}</p>
    {bins.map((tier, i) => {
      const members = groups.filter(item => item.bin === i);
      return <div key={tier.label} style={{ display: "flex", alignItems: "center", gap: 12, borderTop: `1px solid ${tokens.border}`, padding: "10px 0" }}>
        <strong style={{ flex: "0 0 48px", height: 48, display: "grid", placeItems: "center", background: tier.color ?? tokens.muted,
          color: i === 4 ? props.figureStyle ? tokens.surface : "white" : "#190e08", fontSize: 30, lineHeight: 1, borderRadius: 4 }}>{tier.label}</strong>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, minWidth: 0 }}>
          {members.map(({ row }) => <div key={row.key} style={{ display: "flex", alignItems: "center", maxWidth: "100%", gap: 6,
            border: `1px solid ${tokens.border}`, borderLeft: `4px solid ${row.color}`, borderRadius: 5, padding: "5px 7px",
            boxShadow: row.highlighted ? `0 0 6px ${row.color}` : undefined }}>
            <ModelAttributionMark model={row} size={18} /><ModelName row={row} />
            <span style={{ borderRadius: 10, background: tokens.subtleSurface, padding: "1px 6px", fontSize: 12 }}>{props.formatLabel(row.score)}</span>
          </div>)}
          {!members.length && <span style={{ color: tokens.muted }}>—</span>}
        </div>
      </div>;
    })}
  </section>;
}

export function PodiumLeaderboardView(props: RankingProps) {
  const tokens = figureSurface(props.dark, props.figureStyle);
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
            <ModelAttributionMark model={row} size={26} /><ModelName row={row} />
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
      <small>#{row.rank}</small><ModelAttributionMark model={row} size={20} /><ModelName row={row} />
      <strong style={{ borderRight: `3px solid ${row.color}`, paddingRight: 8 }}>{props.formatLabel(row.score)}</strong>
    </div>)}
  </section>;
}

const relativePercent = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2, signDisplay: "exceptZero" });

function signedPercent(percent: number): string {
  if (percent !== 0 && Math.abs(percent) < 0.005) return (percent > 0 ? "+" : "") + formatScore(percent) + "%";
  return relativePercent.format(percent) + "%";
}

export function GapToLeaderRankingView(props: RankingProps & {
  formatDifference: (value: number) => string;
  sample?: boolean;
  anchorId: string | undefined;
  chooseAnchor: (id: string | undefined) => void;
}) {
  const tokens = figureSurface(props.dark, props.figureStyle);
  const rows = rankedRows(props);
  if (!rows.length) return <p>暂无排名数据</p>;
  const anchor = props.anchorId ? rows.find(row => row.key === props.anchorId) : rows[0];
  const paint = props.figureStyle;
  const ink = paint ? figureInk(paint, paint.text) : tokens.ink;
  const barWidth = paintValue(paint, "barWidth") ?? 8;
  const fontSize = paintValue(paint, "fontSize");
  const fontWeight = paintValue(paint, "fontWeight");
  const spacing = paintValue(paint, "spacing");
  const grid = paintValue(paint, "grid");
  const positive = insetEdge(figureEdge(paint, paint?.positive));
  const negative = insetEdge(figureEdge(paint, paint?.negative));
  const radius = paintValue(paint, "radius") ?? tokens.barRadius;
  const selector = !props.sample && <ChoiceSelect id="studio-gap-anchor" aria-label="选择基准模型"
    value={props.anchorId ?? ""} onChange={next => props.chooseAnchor(next || undefined)}
    options={[
      { value: "", label: "跟随榜首" },
      ...(!anchor && props.anchorId ? [{ disabled: true, value: props.anchorId, label: "基准模型不在当前名单" }] : []),
      ...rows.map(row => ({ value: row.key, label: `#${row.rank} ${row.option}` })),
    ]} />;
  if (!anchor) return <section className={plot.plot} aria-label="距基准差距" style={{ ...chartStyle, color: ink }}>
    {selector}
    <p role="status" id={props.sample ? undefined : "studio-gap-missing"}>所选基准不在当前名单。请恢复该模型、扩大显示范围或重新选择基准。</p>
  </section>;
  const extent = Math.max(Math.abs(rows[0].score - anchor.score), Math.abs(anchor.score - rows[rows.length - 1].score));
  const readings = rows.map(row => {
    const gap = compareMetric(anchor.score, row.score, props.sortDirection);
    const percent = relativeScorePercent(props.metric, anchor.score, row.score);
    return {
      gap,
      label: row.key === anchor.key ? "0 (基准)" : `${gap > 0 ? "+" : ""}${props.formatDifference(gap)}`,
      relative: row.key !== anchor.key && percent !== null ? signedPercent(Math.sign(gap) * percent) : "",
    };
  });
  const { parts, tokenEm, columnEm } = measureFigureValues(fontSize
    ? readings.flatMap(item => [item.label, item.relative]) : []);
  const wide = fontSize !== undefined && columnEm * fontSize > 108;
  const plotStyle = wide ? { ...chartStyle, color: ink, "--gap-token": tokenEm, "--gap-column": columnEm } as CSSProperties
    : { ...chartStyle, color: ink };
  return <section className={plot.plot} aria-label="距基准差距" data-wide-value={wide || undefined} style={plotStyle}>
    {selector}
    <p id={props.sample ? undefined : "studio-gap-caption"} style={{ ...caption, color: paint ? ink : tokens.muted }}>{props.metric} · 基准 {anchor.label}（{props.formatLabel(anchor.score)}） · 正值表示领先{anchor.score === 0 && " · 零基准无法计算百分比"}</p>
    {rows.map((row, index) => {
      const { gap, label, relative } = readings[index];
      const width = extent === 0 ? 0 : 50 * Math.abs(gap) / extent;
      const color = gap === 0 ? paint?.neutral ?? tokens.muted :
        gap > 0 ? paint?.positive ?? tokens.positive : paint?.negative ?? tokens.negative;
      return <div key={row.key} className={plot.row} data-testid={props.sample ? undefined : "studio-gap-row"}
        data-gap={gap} data-row={row.key} style={{ borderTop: `1px solid ${grid ?? tokens.border}`,
          paddingBlock: spacing === undefined ? undefined : spacing / 2, fontSize, fontWeight,
          lineHeight: fontSize && 1.35 }}>
        <div style={{ borderLeft: `3px solid ${row.color}`, paddingLeft: 7 }}><ModelName row={row} weight={fontWeight} /></div>
        <div className={plot.mark} style={paint && { minHeight: barWidth + 4 }}>
          <span style={{ position: "absolute", inset: "0 auto 0 50%", borderLeft: `1px solid ${gap === 0 && paint ? paint.neutral : grid ?? tokens.baseline}` }} />
          <span data-figure-ink-mark={props.sample && gap !== 0 ? true : undefined}
            style={{ position: "absolute", top: `calc(50% - ${barWidth / 2}px)`, left: `${gap < 0 ? 50 - width : 50}%`,
            width: `${width}%`, height: barWidth, background: color,
            boxShadow: width ? (gap > 0 ? positive : negative) : undefined,
            borderRadius: gap < 0 ? `${radius}px 0 0 ${radius}px` : `0 ${radius}px ${radius}px 0` }} />
        </div>
        <div style={{ textAlign: "right", color: paint ? figureInk(paint, color) : color, paddingBlock: 4 }}>
          <strong style={{ fontWeight }}>{wide ? parts[index * 2].map((part, i) => i % 2
            ? part : <span key={i}>{part}</span>) : label}</strong>
          {relative && <small style={{ display: "block" }}>相对 {wide ? <span>{relative}</span> : relative}</small>}
        </div>
      </div>;
    })}
  </section>;
}

export function ClevelandDotRankingView(props: RankingProps & { referenceLine: { value: number; label: string } | null }) {
  const tokens = figureSurface(props.dark, props.figureStyle);
  const rows = rankedRows(props);
  if (!rows.length) return <p>暂无排名数据</p>;
  const reference = props.referenceLine;
  const low = Math.min(rows[0].score, rows[rows.length - 1].score, reference?.value ?? Infinity);
  const high = Math.max(rows[0].score, rows[rows.length - 1].score, reference?.value ?? -Infinity);
  const position = (value: number) => high === low ? 50 : 100 * ((value - low) / (high - low));
  const ticks = high === low ? [low] : [low, low / 2 + high / 2, high];
  return <section className={plot.plot} aria-label="圆点排名" style={{ ...chartStyle, color: tokens.ink }}>
    <p style={{ ...caption, color: tokens.muted }}>{props.metric}{reference && ` · 虚线：${reference.label}（${props.formatLabel(reference.value)}）`}</p>
    {rows.map(row => <div key={row.key} className={plot.row} data-testid="studio-dot-row">
      <ModelName row={row} />
      <div className={plot.mark}>
        <span style={{ position: "absolute", inset: "50% 0 auto", borderTop: `1px dashed ${tokens.grid}` }} />
        {reference && <span style={{ position: "absolute", top: 0, bottom: 0, left: `${position(reference.value)}%`, borderLeft: `1px dashed ${tokens.frontier}` }} />}
        <span style={{ position: "absolute", left: `${position(row.score)}%`, top: "50%", transform: "translate(-50%,-50%)",
          width: 10, height: 10, borderRadius: "50%", background: row.color, border: `1px solid ${tokens.baseline}`,
          outline: row.highlighted ? `2px solid ${tokens.ink}` : undefined, outlineOffset: 2 }} />
      </div>
      <strong style={{ textAlign: "right" }}>{props.formatLabel(row.score)}</strong>
    </div>)}
    <div className={plot.row}><div className={plot.axis} style={{ justifyContent: ticks.length === 1 ? "center" : "space-between",
      borderTop: `1px solid ${tokens.baseline}`, color: tokens.muted }}>
      {ticks.map((tick, i) => <span key={i}>{props.formatLabel(tick)}</span>)}
    </div></div>
  </section>;
}
