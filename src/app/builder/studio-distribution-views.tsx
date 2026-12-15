"use client";

import { useStylePreview } from "./chart-library/chart-preview";

import { figureEdge, figureInk, figureSurface, insetEdge } from "./figure-paint";
import { figureBounds } from "./figure-bounds";
import { paintValue, type FigureStyle } from "../../shared/figure-style";
import type { RankingAppearance } from "./studio/_ranking/use-ranking-appearance";
import { chartSurfaceTokens, chartTheme } from "./chart-theme";
import type { RankedModel, SortDirection } from "./model-ranking";
import type { BudgetData } from "./_leaderboards/ranking-chart-data";
import { cumulativeCounts } from "./sample-statistics";
import styles from "./studio-distribution-views.module.css";

interface HistogramBin {
  low: number;
  high: number;
  count: number;
}

const boundFormat = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 8, useGrouping: false });

function scoreBins(models: readonly RankedModel[]): HistogramBin[] {
  const scores = models.map(model => model.score);
  if (!scores.length) return [];
  const low = Math.min(...scores);
  const high = Math.max(...scores);
  if (low === high) return [{ low, high, count: scores.length }];

  const binCount = Math.min(8, Math.ceil(Math.sqrt(scores.length)));
  const edges = Array.from({ length: binCount }, (_, index) => low + (high - low) * (index / binCount));
  const boundaries = [...new Set([...edges, high])];
  return boundaries.slice(0, -1).map((edge, index) => {
    const next = boundaries[index + 1];
    const last = index === boundaries.length - 2;
    const count = scores.filter(score => score >= edge && (score < next || last && score === next)).length;
    return { low: edge, high: next, count };
  });
}

function accentColor(dark: boolean): string {
  return dark ? "#a78bfa" : chartTheme.brandPurple;
}

export function StudioScoreDistribution({ models, metric, scoreUnit, sortDirection, dark, figureStyle, sample }: {
  figureStyle?: FigureStyle;
  sample?: boolean;
  models: readonly RankedModel[];
  metric: string;
  scoreUnit: string;
  sortDirection: SortDirection;
  dark: boolean;
}) {
  const tokens = chartSurfaceTokens(dark);
  const ink = figureStyle ? figureInk(figureStyle, figureStyle.text) : tokens.ink;
  const type = { fontSize: paintValue(figureStyle, "fontSize"), fontWeight: paintValue(figureStyle, "fontWeight") };
  const track = paintValue(figureStyle, "grid") ?? tokens.subtleSurface;
  const radius = paintValue(figureStyle, "radius");
  const fill = paintValue(figureStyle, "distribution") ?? accentColor(dark);
  const bins = scoreBins(models);
  if (!bins.length) return <p>暂无排名数据</p>;
  const peak = Math.max(...bins.map(bin => bin.count));
  const outline = insetEdge(figureEdge(figureStyle, fill, track));
  const bounds = type.fontSize !== undefined ? figureBounds([bins[0].low, ...bins.map(bin => bin.high)]) : undefined;
  return <section data-testid={sample ? undefined : "studio-score-distribution"} aria-label="得分分布"
    className={type.fontSize ? `${styles.figure} ${styles.styled}` : styles.figure} style={{ color: ink, ...type }}>
    <h3>得分分布</h3>
    <p className={styles.note} style={{ color: figureStyle ? ink : tokens.muted }}>{metric}{scoreUnit && ` · 单位 ${scoreUnit}`} · {sortDirection === "asc" ? "越低越好" : "越高越好"} · {models.length} 项{bounds?.approximate && " · ≈ 为边界约值，按原值分组"}</p>
    <ul className={styles.bins} style={{ rowGap: paintValue(figureStyle, "spacing") }}>
      {bins.map(({ low, high, count }, index) => {
        const last = index === bins.length - 1;
        const label = low === high ? String(low) : `[${low}, ${high}${last ? "]" : ")"}`;
        const display = !bounds || low === high ? label :
          `[${bounds.labels[index]}, ${bounds.labels[index + 1]}${last ? "]" : ")"}`;
        return <li key={low} data-testid={sample ? undefined : "studio-score-bin"} data-count={count} className={styles.bin}>
          <span className={styles.interval} style={type} title={label} aria-label={display !== label ? label : undefined}>{display}</span>
          <span aria-hidden="true" className={styles.track} style={{ background: track, height: paintValue(figureStyle, "barWidth"), borderRadius: radius }}>
            <span data-figure-ink-mark={sample && count ? true : undefined}
              style={{ width: `${count / peak * 100}%`, background: fill,
              boxShadow: count ? outline : undefined, borderRadius: radius }} />
          </span>
          <strong style={type}>{count} 项</strong>
        </li>;
      })}
    </ul>
  </section>;
}

const plot = { left: 38, right: 532, top: 20, bottom: 177 };

export function StudioBudgetCoverage({ budget: data, costLabel, dark, figureStyle, field, commit }: {
  figureStyle?: FigureStyle;
  budget: BudgetData;
  costLabel: string;
  dark: boolean;
  field: RankingAppearance["budget"];
  commit: () => void;
}) {
  const sample = useStylePreview();
  const tokens = figureSurface(dark, figureStyle);
  const accent = paintValue(figureStyle, "accent") ?? accentColor(dark);
  const edge = figureEdge(figureStyle, accent);
  const { measure, priced, missing } = data;
  const steps = cumulativeCounts(priced.map(model => model.cost));
  const last = steps.at(-1);

  if (!measure) return <p data-testid="studio-budget-unavailable">预算覆盖需要使用货币计量的成本字段。</p>;
  if (!last) return <p data-testid="studio-budget-unavailable">当前发布范围内暂无已报价条目。</p>;

  const comparator = measure.denominator ? "报价上限" : "预算上限";
  const unit = measure.denominator ? `${measure.currency} / ${measure.denominator}` : measure.currency;
  const price = (value: number) => `${value} ${unit}`;
  const tickPrice = (value: number) => {
    const label = boundFormat.format(value);
    return `${Number(label) === value ? "" : "≈"}${label}${measure.denominator ? "" : ` ${measure.currency}`}`;
  };
  const rightPrice = Math.max(last.value, 1e-6) * 1.06;
  const x = (value: number) => plot.left + value / rightPrice * (plot.right - plot.left);
  const y = (count: number) => plot.bottom - count / last.count * (plot.bottom - plot.top);
  const path = `M ${plot.left} ${plot.bottom} ${steps.map(step => `H ${x(step.value)} V ${y(step.count)}`).join(" ")} H ${plot.right}`;
  const budget = field.value;
  const covered = budget === null ? null : steps.findLast(step => step.value <= budget)?.count ?? 0;
  const countTicks = Array.from(new Set([0, Math.round(last.count / 2), last.count]));
  const costTicks = last.value === 0 ? [0] : [0, last.value / 2, last.value];

  return <section data-testid="studio-budget-coverage" aria-label="预算覆盖" className={styles.figure} style={{ color: tokens.ink }}>
    <h3>预算覆盖</h3>
    <p className={styles.note} style={{ color: tokens.muted }}>{costLabel} · 已报价 {priced.length} 项{missing > 0 && ` · 缺少报价 ${missing} 项`}</p>
    {!sample && <label className={styles.budgetField} data-export-exclude="true">
      <span>{comparator}（{unit}）</span>
      <input id="studio-budget-limit" type="text" inputMode="decimal" value={field.text}
        aria-invalid={Boolean(field.error)} aria-describedby={field.error ? "studio-budget-error" : undefined}
        onChange={event => field.edit(event.currentTarget.value)} onBlur={commit}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") field.discard();
        }} />
    </label>}
    {!sample && field.error && <p id="studio-budget-error" data-export-exclude="true" role="alert">{field.error}</p>}
    {budget !== null && <p data-testid="studio-budget-count">
      {measure.denominator ? `报价不高于 ${price(budget)} 的有 ` : `预算 ${price(budget)} 可覆盖 `}
      <strong>{covered} / {priced.length}</strong> 项已报价条目
    </p>}
    <svg className={styles.stepPlot} viewBox={`0 0 552 ${measure.denominator ? 240 : 215}`} role="img"
      aria-label={`成本不超过${comparator}的条目累计数`} style={{ color: tokens.muted }}>
      {countTicks.map(count => <g key={count}>
        <line x1={plot.left} x2={plot.right} y1={y(count)} y2={y(count)} stroke={tokens.grid} />
        <text x={plot.left - 9} y={y(count)} textAnchor="end" dominantBaseline="middle">{count}</text>
      </g>)}
      {costTicks.map(cost => <text key={cost} x={x(cost)} y={plot.bottom + 22} textAnchor={cost === 0 ? "start" : cost === last.value ? "end" : "middle"}>{tickPrice(cost)}</text>)}
      {measure.denominator && <text x={(plot.left + plot.right) / 2} y="228" textAnchor="middle">报价（{unit}）</text>}
      <path d={`${path} V ${plot.bottom} Z`} fill={accent} opacity=".12" />
      {edge && <path d={path} stroke={edge} strokeWidth="4.5" fill="none" />}
      <path d={path} stroke={accent} strokeWidth="2.5" fill="none" />
      {steps.map(step => <circle key={step.value} data-testid="studio-budget-step" data-cost={step.value} data-count={step.count} cx={x(step.value)} cy={y(step.count)} r="3" fill={accent} stroke={edge}>
        <title>{price(step.value)} · {step.count} 项</title>
      </circle>)}
      {budget !== null && covered !== null && budget <= rightPrice && <g aria-hidden="true">
        <line x1={x(budget)} x2={x(budget)} y1={plot.top} y2={plot.bottom} stroke={tokens.inkSecondary} strokeDasharray={tokens.gridDash} />
        <circle cx={x(budget)} cy={y(covered)} r="5" stroke={tokens.ink} strokeWidth="2" fill={tokens.surface} />
      </g>}
    </svg>
    <details className={styles.thresholds} data-export-exclude="true">
      <summary>{measure.denominator ? "报价档位明细" : "预算档位明细"}</summary>
      <ul>
        {steps.map(step => <li key={step.value}><span>{price(step.value)}</span> <strong>{step.count} 项</strong></li>)}
      </ul>
    </details>
  </section>;
}
