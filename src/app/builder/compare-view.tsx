"use client";

import { useStylePreview } from "./chart-library/chart-preview";

import { modelBrand } from "./model-brand";
import { ArrowLeftRight, Trophy } from "lucide-react";

import { ModelAttributionMark } from "./model-attribution-mark";
import { compareMetric, competitionRanks, formatSecondaryEfficiency, formatSecondaryValue, secondaryMeasure, formatScore, formatScorePercent, relativeScorePercent, scoreScale, type RankedModel, type RankingDataset } from "./model-ranking";
import { displayedSecondary, rankingLabelFor, taskReader } from "./_leaderboards/ranking-filters-data";
import { TaskQuote } from "./_overview/task-quote";
import { hasMeasurementEdit } from "../../shared/score-measurement";
import styles from "./builder.module.css";
import card from "./compare-view.module.css";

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
  dataset,
  customColors,
  selection,
  emptySelectionMessage,
  scoreFormat,
}: {
  sorted: (RankedModel & { color?: string })[];
  dataset: RankingDataset;
  customColors: Record<string, string>;
  scoreFormat?: CompareScoreFormat;
  emptySelectionMessage?: string;
  selection: { left: number; right: number; change: (left: number, right: number) => void };
}) {
  const sample = useStylePreview();
  const labelFor=rankingLabelFor(dataset.models);
  if (sorted.length < 2) {
    return <p className={styles.empty}>当前榜单不足 2 个对象，添加更多条目后即可进行正面 PK 对比。</p>;
  }

  const { left: safeLeft, right: safeRight, change: changeSides } = selection;
  const left = sorted[safeLeft];
  const right = sorted[safeRight];
  const ranks = competitionRanks(sorted, dataset.sortDirection ?? "desc");
  const score = scoreFormat ?? plainScoreFormat;
  return (
    <div className={styles.compareWrap}>
      {!sample && <div className={styles.comparePickers} data-export-exclude="true">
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
                #{ranks.get(model.score)} {labelFor(model)} · {model.provider}（{score.value(model.score)}）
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
                #{ranks.get(model.score)} {labelFor(model)} · {model.provider}（{score.value(model.score)}）
              </option>
            ))}
          </select>
        </label>
      </div>}

      {left && right ? <ComparisonCards left={left} right={right} ranks={ranks} dataset={dataset}
        customColors={customColors} score={score} /> :
        <p id={sample ? undefined : "compare-selection-unavailable"} className={styles.empty}>{emptySelectionMessage ?? "已选模型不在当前范围。可调整筛选或重新选择。"}</p>}
    </div>
  );
}

function ComparisonCards({ left, right, ranks, dataset, customColors, score }: {
  left: RankedModel & { color?: string };
  right: RankedModel & { color?: string };
  ranks: ReadonlyMap<number, number>;
  score: CompareScoreFormat;
  dataset: RankingDataset;
  customColors: Record<string, string>;
}) {
  const sample = useStylePreview();
  const labelFor=rankingLabelFor(dataset.models);
  const { metric } = dataset;
  const sortDirection = dataset.sortDirection ?? "desc";
  const costLabel = dataset.costLabel ?? "每任务成本（USD）";
  const { kind, unit } = secondaryMeasure(costLabel);
  const ratioLabel = { currency: "相对成本", token: "相对用量", other: "副轴相对值" }[kind];
  const leftColor = left.color ?? customColors[left.provider] ?? modelBrand(left).color;
  const rightColor = right.color ?? customColors[right.provider] ?? modelBrand(right).color;
  const scoreDiff = left.score - right.score;
  const winningSide = compareMetric(left.score, right.score, sortDirection) < 0 ? "A" : "B";
  const trailing = winningSide === "A" ? right : left;
  const leading = winningSide === "A" ? left : right;
  const relativeDifference = relativeScorePercent(metric, trailing.score, leading.score);
  const position = scoreScale([left.score, right.score]);
  const readMeasures = taskReader(dataset);
  const leftMeasures = readMeasures(left);
  const rightMeasures = readMeasures(right);
  const leftValue = displayedSecondary(left, leftMeasures);
  const rightValue = displayedSecondary(right, rightMeasures);
  return (<>
      <div className={styles.compareGrid}>
        {[
          { side: "A", model: left, color: leftColor, measures: leftMeasures, value: leftValue, other: rightValue },
          { side: "B", model: right, color: rightColor, measures: rightMeasures, value: rightValue, other: leftValue },
        ].map(({ side, model, color, measures, value, other }) => {
          const isWinner = scoreDiff !== 0 && side === winningSide;
          return (
            <article data-testid={`compare-card-${side}`} key={side} className={card.panel}>
              <div className={card.identity}>
                <span className={card.logo}><ModelAttributionMark model={model} size={26} /></span>
                <div>
                  <h3>{labelFor(model)}</h3>
                  <span>{model.provider}</span>
                </div>
                <span className={card.rank}>#{String(ranks.get(model.score)).padStart(2, "0")}</span>
              </div>
              <div className={card.score}>
                <strong>{score.value(model.score)}</strong>
                <span>{metric}</span>
                {isWinner && (
                  <span className={card.winner} data-testid="compare-winner">
                    <Trophy size={12} /> {sortDirection === "asc" ? "数值更低" : "分数领先"}
                  </span>
                )}
              </div>
              <div className={card.track}>
                <span style={{ marginLeft: `${Math.min(position(0), position(model.score))}%`, width: `${Math.abs(position(model.score) - position(0))}%`, backgroundColor: color }} />
              </div>
              {hasMeasurementEdit(model) && <p className={card.note}>已编辑 · 原值 {model.originalMeasurement && score.value(model.originalMeasurement.score)}</p>}
              <dl className={card.stats}>
                {measures.minutes !== null && <div><dt>每任务耗时（分钟）</dt><dd>{measures.minutes}</dd></div>}
                <div>
                  <dt>{costLabel}</dt>
                  <dd><TaskQuote model={model} dataset={dataset} measures={measures} /></dd>
                </div>
                <div>
                  <dt>{ratioLabel}</dt>
                  <dd>{formatRatio(value, other, costLabel)}</dd>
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

      <div id={sample ? undefined : "compare-verdict"} className={styles.compareVerdict}>
        <strong>正面结论：</strong>
        {scoreDiff === 0 ? (
          <span>
            <b>{labelFor(left)}</b> 与 <b>{labelFor(right)}</b> 在 {metric} 上持平（{score.value(left.score)}）。
          </span>
        ) : (
          <span>
            <b>{labelFor(winningSide === "A" ? left : right)}</b> 的 {metric} {sortDirection === "asc" ? "低" : "高"}{" "}
            <b>{score.difference(Math.abs(scoreDiff))}</b>
            {relativeDifference !== null ? `（以${labelFor(trailing)}为基准，差 ${formatScorePercent(relativeDifference)}）。`
              : /(?:\bIPS\b|净分)/i.test(metric) ? "（参照池净分差）。" : "。"}
          </span>
        )}
      </div>
    </>
  );
}
