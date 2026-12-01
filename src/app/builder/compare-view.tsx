"use client";

import { modelBrand } from "./model-brand";
import { useState } from "react";
import { ArrowLeftRight, Trophy } from "lucide-react";

import { ProviderMark } from "./chart-tooltip";
import { compareMetric, competitionRanks, formatSecondaryEfficiency, formatSecondaryValue, secondaryMeasure, formatScore, scoreScale, type RankedModel, type SortDirection } from "./model-ranking";
import styles from "./builder.module.css";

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
}: {
  sorted: (RankedModel & { color?: string })[];
  metric: string;
  sortDirection: SortDirection;
  costLabel: string;
  customColors: Record<string, string>;
}) {
  const [leftIndex, setLeftIndex] = useState(0);
  const [rightIndex, setRightIndex] = useState(sorted.length > 1 ? 1 : 0);

  if (sorted.length < 2) {
    return <p className={styles.empty}>当前榜单不足 2 个对象，添加更多条目后即可进行正面 PK 对比。</p>;
  }

  const safeLeft = Math.min(leftIndex, sorted.length - 1);
  const safeRight = Math.min(rightIndex, sorted.length - 1);
  const left = sorted[safeLeft];
  const right = sorted[safeRight];
  const ranks = competitionRanks(sorted, sortDirection);
  const { kind, unit } = secondaryMeasure(costLabel);
  const ratioLabel = { currency: "相对成本", token: "相对用量", other: "副轴相对值" }[kind];
  const leftColor = left.color ?? customColors[left.provider] ?? modelBrand(left).color;
  const rightColor = right.color ?? customColors[right.provider] ?? modelBrand(right).color;

  const scoreDiff = left.score - right.score;
  const winningSide = compareMetric(left.score, right.score, sortDirection) < 0 ? "A" : "B";
  const trailingScore = winningSide === "A" ? right.score : left.score;
  const position = scoreScale([left.score, right.score]);

  function swapSides() {
    setLeftIndex(safeRight);
    setRightIndex(safeLeft);
  }

  return (
    <div className={styles.compareWrap}>
      <div className={styles.comparePickers} data-export-exclude="true">
        <label className={styles.comparePicker}>
          <span>模型 A</span>
          <select
            id="compare-select-left"
            value={safeLeft}
            onChange={(event) => setLeftIndex(Number(event.target.value))}
          >
            {sorted.map((model, index) => (
              <option key={`${model.name}-${index}`} value={index}>
                #{ranks.get(model.score)} {model.name}（{formatScore(model.score)}）
              </option>
            ))}
          </select>
        </label>

        <button type="button" id="compare-swap" className={styles.iconBtn} onClick={swapSides} title="交换左右">
          <ArrowLeftRight size={15} /> 交换
        </button>

        <label className={styles.comparePicker}>
          <span>模型 B</span>
          <select
            id="compare-select-right"
            value={safeRight}
            onChange={(event) => setRightIndex(Number(event.target.value))}
          >
            {sorted.map((model, index) => (
              <option key={`${model.name}-${index}`} value={index}>
                #{ranks.get(model.score)} {model.name}（{formatScore(model.score)}）
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={styles.compareGrid}>
        {[
          { side: "A", model: left, color: leftColor, other: right },
          { side: "B", model: right, color: rightColor, other: left },
        ].map(({ side, model, color, other }) => {
          const isWinner = scoreDiff !== 0 && side === winningSide;
          return (
            <article key={side} className={styles.compareCard} style={{ borderTopColor: color }}>
              <div className={styles.compareCardHead}>
                <span className={styles.compareRank}>#{String(ranks.get(model.score)).padStart(2, "0")}</span>
                {isWinner && (
                  <span className={styles.compareWinner} data-testid="compare-winner">
                    <Trophy size={12} /> {sortDirection === "asc" ? "数值更低" : "分数领先"}
                  </span>
                )}
              </div>
              <div className={styles.compareIdentity}>
                <ProviderMark provider={model.provider} modelName={model.name} size={26} />
                <div>
                  <h3>{model.name}</h3>
                  <span>{model.provider}</span>
                </div>
              </div>
              <div className={styles.compareBigScore}>
                <strong>{formatScore(model.score)}</strong>
                <span>{metric}</span>
              </div>
              <div className={styles.compareBarTrack}>
                <span style={{ marginLeft: `${Math.min(position(0), position(model.score))}%`, width: `${Math.abs(position(model.score) - position(0))}%`, backgroundColor: color }} />
              </div>
              <dl className={styles.compareStats}>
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
            <b>{left.name}</b> 与 <b>{right.name}</b> 在 {metric} 上持平（{formatScore(left.score)}）。
          </span>
        ) : (
          <span>
            <b>{winningSide === "A" ? left.name : right.name}</b> 的 {metric} {sortDirection === "asc" ? "低" : "高"}{" "}
            <b>{formatScore(Math.abs(scoreDiff))}</b>
            {trailingScore === 0 ? "。" : `（${(Math.abs(scoreDiff / trailingScore) * 100).toFixed(1)}%）。`}
          </span>
        )}
      </div>
    </div>
  );
}
