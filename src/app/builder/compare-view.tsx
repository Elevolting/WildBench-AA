"use client";

import { modelBrand } from "./model-brand";
import { ArrowLeftRight, Trophy } from "lucide-react";

import { ModelAttributionMark } from "./model-attribution-mark";
import { compareMetric, competitionRanks, formatSecondaryEfficiency, formatSecondaryValue, secondaryMeasure, formatScore, scoreScale, type RankedModel, type SortDirection } from "./model-ranking";
import { serviceLabel } from "./ranking-browser-state";
import { hasMeasurementEdit } from "../../shared/score-measurement";
import styles from "./builder.module.css";

interface CompareScoreFormat {
  value: (score: number) => string;
  difference: (score: number) => string;
}

const plainScoreFormat: CompareScoreFormat = { value: formatScore, difference: formatScore };

function formatRatio(a: number | null, b: number | null, label: string): string {
  if (a === null || b === null) return "—";
  if (a === b) return "持平";
  if (a === 0 || b === 0) return `${formatSecondaryValue(a, label)} 对 ${formatSecondaryValue(b, label)}`;
  if (a < b) return `低 ${((1 - a / b) * 100).toFixed(1)}%`;
  return `为其 ${(a / b).toFixed(2)} 倍`;
}

export function CompareView({
  sorted,
  metric,
  sortDirection,
  costLabel,
  customColors,
  selection,
  emptySelectionMessage,
  scoreFormat,
}: {
  sorted: (RankedModel & { color?: string })[];
  metric: string;
  sortDirection: SortDirection;
  costLabel: string;
  customColors: Record<string, string>;
  scoreFormat?: CompareScoreFormat;
  emptySelectionMessage?: string;
  selection: { left: number; right: number; change: (left: number, right: number) => void };
}) {
  if (sorted.length < 2) {
    return <p className={styles.empty}>当前榜单不足 2 个对象，添加更多条目后即可进行正面 PK 对比。</p>;
  }

  const { left: safeLeft, right: safeRight, change: changeSides } = selection;
  const left = sorted[safeLeft];
  const right = sorted[safeRight];
  const ranks = competitionRanks(sorted, sortDirection);
  const score = scoreFormat ?? plainScoreFormat;
  return (
    <div className={styles.compareWrap}>
      <div className={styles.comparePickers} data-export-exclude="true">
        <label className={styles.comparePicker}>
          <span>模型 A</span>
          <select
            id="compare-select-left"
            value={left ? safeLeft : ""}
            onChange={(event) => changeSides(Number(event.target.value), safeRight)}
          >
            <option value="" disabled>请选择可见模型</option>
            {sorted.map((model, index) => (
              <option key={`${model.name}-${index}`} value={index}>
                #{ranks.get(model.score)} {serviceLabel(model)} · {model.provider}（{score.value(model.score)}）
              </option>
            ))}
          </select>
        </label>

        <button type="button" id="compare-swap" className={styles.iconBtn} onClick={() => changeSides(safeRight, safeLeft)} disabled={!left || !right} title="交换左右">
          <ArrowLeftRight size={15} /> 交换
        </button>

        <label className={styles.comparePicker}>
          <span>模型 B</span>
          <select
            id="compare-select-right"
            value={right ? safeRight : ""}
            onChange={(event) => changeSides(safeLeft, Number(event.target.value))}
          >
            <option value="" disabled>请选择可见模型</option>
            {sorted.map((model, index) => (
              <option key={`${model.name}-${index}`} value={index}>
                #{ranks.get(model.score)} {serviceLabel(model)} · {model.provider}（{score.value(model.score)}）
              </option>
            ))}
          </select>
        </label>
      </div>

      {left && right ? <ComparisonCards left={left} right={right} ranks={ranks} metric={metric}
        sortDirection={sortDirection} costLabel={costLabel} customColors={customColors} score={score} /> :
        <p id="compare-selection-unavailable" className={styles.empty}>{emptySelectionMessage ?? "已选模型不在当前范围。可调整筛选或重新选择。"}</p>}
    </div>
  );
}

function ComparisonCards({ left, right, ranks, metric, sortDirection, costLabel, customColors, score }: {
  left: RankedModel & { color?: string };
  right: RankedModel & { color?: string };
  ranks: ReadonlyMap<number, number>;
  score: CompareScoreFormat;
  metric: string;
  sortDirection: SortDirection;
  costLabel: string;
  customColors: Record<string, string>;
}) {
  const { kind, unit } = secondaryMeasure(costLabel);
  const ratioLabel = { currency: "相对成本", token: "相对用量", other: "副轴相对值" }[kind];
  const leftColor = left.color ?? customColors[left.provider] ?? modelBrand(left).color;
  const rightColor = right.color ?? customColors[right.provider] ?? modelBrand(right).color;
  const scoreDiff = left.score - right.score;
  const winningSide = compareMetric(left.score, right.score, sortDirection) < 0 ? "A" : "B";
  const trailing = winningSide === "A" ? right : left;
  const ratioScale = /^(?:(?:每任务|平均)?(?:成本|耗时|用时|延迟)|(?:分钟|秒|毫秒|USD)\s*\/\s*任务)/i.test(metric);
  const relativeDifference = ratioScale && left.score > 0 && right.score > 0
    ? Math.abs(scoreDiff) / trailing.score * 100 : null;
  const position = scoreScale([left.score, right.score]);
  return (<>
      <div className={styles.compareGrid}>
        {[
          { side: "A", model: left, color: leftColor, other: right },
          { side: "B", model: right, color: rightColor, other: left },
        ].map(({ side, model, color, other }) => {
          const isWinner = scoreDiff !== 0 && side === winningSide;
          return (
            <article data-testid={`compare-card-${side}`} key={side} className={styles.compareCard} style={{ borderTopColor: color }}>
              <div className={styles.compareCardHead}>
                <span className={styles.compareRank}>#{String(ranks.get(model.score)).padStart(2, "0")}</span>
                {isWinner && (
                  <span className={styles.compareWinner} data-testid="compare-winner">
                    <Trophy size={12} /> {sortDirection === "asc" ? "数值更低" : "分数领先"}
                  </span>
                )}
              </div>
              <div className={styles.compareIdentity}>
                <ModelAttributionMark model={model} size={26} />
                <div>
                  <h3>{serviceLabel(model)}</h3>
                  <span>{model.provider}</span>
                </div>
              </div>
              <div className={styles.compareBigScore}>
                <strong>{score.value(model.score)}</strong>
                <span>{metric}</span>
              </div>
              <div className={styles.compareBarTrack}>
                <span style={{ marginLeft: `${Math.min(position(0), position(model.score))}%`, width: `${Math.abs(position(model.score) - position(0))}%`, backgroundColor: color }} />
              </div>
              {hasMeasurementEdit(model) && <p>已编辑 · 原值 {model.originalMeasurement && score.value(model.originalMeasurement.score)}</p>}
              <dl className={styles.compareStats}>
                {model.taskMinutes !== undefined && <div><dt>每任务耗时（分钟）</dt><dd>{model.taskMinutes}</dd></div>}
                <div>
                  <dt>{costLabel}</dt>
                  <dd>{formatSecondaryValue(model.cost, costLabel)}</dd>
                </div>
                <div>
                  <dt>{ratioLabel}</dt>
                  <dd>{formatRatio(model.cost, other.cost, costLabel)}</dd>
                </div>
                {sortDirection === "desc" && unit && <div>
                  <dt>单位{kind === "currency" ? "成本" : kind === "token" ? "用量" : "副轴值"}得分</dt>
                  <dd>{formatSecondaryEfficiency(model.score, model.cost, unit)}</dd>
                </div>}
                <div>
                  <dt>API 状态</dt>
                  <dd>{model.publicApi === false ? "无公开 API" : model.publicApi === true ? "公开 API" : "—"}</dd>
                </div>
              </dl>
            </article>
          );
        })}
      </div>

      <div id="compare-verdict" className={styles.compareVerdict}>
        <strong>正面结论：</strong>
        {scoreDiff === 0 ? (
          <span>
            <b>{serviceLabel(left)}</b> 与 <b>{serviceLabel(right)}</b> 在 {metric} 上持平（{score.value(left.score)}）。
          </span>
        ) : (
          <span>
            <b>{serviceLabel(winningSide === "A" ? left : right)}</b> 的 {metric} {sortDirection === "asc" ? "低" : "高"}{" "}
            <b>{score.difference(Math.abs(scoreDiff))}</b>
            {relativeDifference !== null ? `（以${serviceLabel(trailing)}为基准，差 ${relativeDifference.toFixed(1)}%）。`
              : /(?:\bIPS\b|净分)/i.test(metric) ? "（参照池净分差）。" : "。"}
          </span>
        )}
      </div>
    </>
  );
}
