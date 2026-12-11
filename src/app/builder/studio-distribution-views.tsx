"use client";

import { useState } from "react";
import { chartSurfaceTokens, chartTheme } from "./chart-theme";
import { knownCostModels, secondaryMeasure, type RankedModel, type SortDirection } from "./model-ranking";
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

export function StudioScoreDistribution({ models, metric, scoreUnit, sortDirection, dark }: {
  models: readonly RankedModel[];
  metric: string;
  scoreUnit: string;
  sortDirection: SortDirection;
  dark: boolean;
}) {
  const tokens = chartSurfaceTokens(dark);
  const bins = scoreBins(models);
  if (!bins.length) return <p>暂无排名数据</p>;
  const peak = Math.max(...bins.map(bin => bin.count));
  return <section data-testid="studio-score-distribution" aria-label="得分分布" className={styles.figure} style={{ color: tokens.ink }}>
    <h3>得分分布</h3>
    <p className={styles.note} style={{ color: tokens.muted }}>{metric}{scoreUnit && ` · 单位 ${scoreUnit}`} · {sortDirection === "asc" ? "越低越好" : "越高越好"} · {models.length} 项</p>
    <ul className={styles.bins}>
      {bins.map(({ low, high, count }, index) => {
        const last = index === bins.length - 1;
        const label = low === high ? String(low) : `[${low}, ${high}${last ? "]" : ")"}`;
        return <li key={low} data-testid="studio-score-bin" data-count={count} className={styles.bin}>
          <span className={styles.interval} title={label}>{label}</span>
          <span aria-hidden="true" className={styles.track} style={{ background: tokens.subtleSurface }}>
            <span style={{ width: `${count / peak * 100}%`, background: accentColor(dark) }} />
          </span>
          <strong>{count} 项</strong>
        </li>;
      })}
    </ul>
  </section>;
}

const plot = { left: 38, right: 532, top: 20, bottom: 177 };

function quoteMeasure(label: string): { currency: string; denominator: string } | null {
  const name = label.trim();
  if (!name) return null;
  const qualified = /^(.*?)[（(]([^()（）]+)[）)]$/.exec(name);
  const rate = /^(.+?)(?:[\/／]|\s+per\s+)(.+)$/i.exec((qualified?.[2] ?? name).trim());
  const currency = secondaryMeasure((rate?.[1] ?? name).trim().normalize("NFKC"));
  if (currency.kind !== "currency") return null;
  const caption = qualified?.[1].trim().replace(/\s*(?:成本|价格|费用|报价)\s*$/, "") ?? "";
  const namedDenominator = /^每(?:个)?(.+)$/.exec(caption)?.[1] ?? /\bper\s+(.+)$/i.exec(caption)?.[1];
  return { currency: currency.unit, denominator: (rate?.[2] ?? namedDenominator ?? "").trim() };
}

export function StudioBudgetCoverage({ models, costLabel, dark, budgetLimit, onBudgetChange }: {
  models: readonly RankedModel[];
  costLabel: string;
  dark: boolean;
  budgetLimit: number | undefined;
  onBudgetChange: (budget: number | undefined) => void;
}) {
  const [editingBudget, setEditingBudget] = useState<string | null>(null);
  const budgetText = editingBudget ?? (budgetLimit === undefined ? "" : String(budgetLimit));
  const tokens = chartSurfaceTokens(dark);
  const measure = quoteMeasure(costLabel);
  const priced = knownCostModels(models);
  const missing = models.length - priced.length;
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
  const candidateBudget = Number(budgetText);
  const budget = budgetText.trim() !== "" && Number.isFinite(candidateBudget) && candidateBudget >= 0 ? candidateBudget : null;
  const covered = budget === null ? null : steps.findLast(step => step.value <= budget)?.count ?? 0;
  const countTicks = Array.from(new Set([0, Math.round(last.count / 2), last.count]));
  const costTicks = last.value === 0 ? [0] : [0, last.value / 2, last.value];

  return <section data-testid="studio-budget-coverage" aria-label="预算覆盖" className={styles.figure} style={{ color: tokens.ink }}>
    <h3>预算覆盖</h3>
    <p className={styles.note} style={{ color: tokens.muted }}>{costLabel} · 已报价 {priced.length} 项{missing > 0 && ` · 缺少报价 ${missing} 项`}</p>
    <label className={styles.budgetField} data-export-exclude="true">
      <span>{comparator}（{unit}）</span>
      <input id="studio-budget-limit" type="number" min="0" step="any" value={budgetText} onChange={event => {
        const input = event.currentTarget;
        const value = input.value;
        setEditingBudget(value);
        if (input.validity.badInput) return;
        if (value === "") onBudgetChange(undefined);
        else if (input.validity.valid && Number.isFinite(input.valueAsNumber)) onBudgetChange(input.valueAsNumber);
      }} onBlur={() => setEditingBudget(null)} />
    </label>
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
      <path d={`${path} V ${plot.bottom} Z`} fill={accentColor(dark)} opacity=".12" />
      <path d={path} stroke={accentColor(dark)} strokeWidth="2.5" fill="none" />
      {steps.map(step => <circle key={step.value} data-testid="studio-budget-step" data-cost={step.value} data-count={step.count} cx={x(step.value)} cy={y(step.count)} r="3" fill={accentColor(dark)}>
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
