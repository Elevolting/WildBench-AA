"use client";

import { useState } from "react";
import { ArrowLeftRight, Trophy } from "lucide-react";

import { ProviderMark } from "./chart-tooltip";
import { formatCost, formatScore, scoreScale, providerBrand, type RankedModel } from "./model-ranking";
import styles from "./builder.module.css";

function rankOf(sorted: readonly RankedModel[], target: RankedModel): number {
  return sorted.findIndex((item) => item.score === target.score) + 1;
}

function formatRatio(a: number | null, b: number | null): string {
  if (a === null || b === null || a <= 0 || b <= 0) return "—";
  if (Math.abs(a - b) < 1e-6) return "成本持平";
  if (a < b) {
    const savings = ((1 - a / b) * 100).toFixed(1);
    return `便宜 ${savings}%（${(b / a).toFixed(2)}×）`;
  }
  return `贵 ${(a / b).toFixed(2)}×`;
}

export function CompareView({
  sorted,
  metric,
  costLabel,
  customColors,
}: {
  sorted: RankedModel[];
  metric: string;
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
  const leftRank = rankOf(sorted, left);
  const rightRank = rankOf(sorted, right);
  const leftColor = customColors[left.provider] ?? providerBrand(left.provider).color;
  const rightColor = customColors[right.provider] ?? providerBrand(right.provider).color;

  const scoreDiff = left.score - right.score;
  const position = scoreScale([left.score, right.score]);
  const leftEfficiency = left.cost && left.cost > 0 ? left.score / left.cost : null;
  const rightEfficiency = right.cost && right.cost > 0 ? right.score / right.cost : null;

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
                #{rankOf(sorted, model)} {model.name}（{formatScore(model.score)}）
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
                #{rankOf(sorted, model)} {model.name}（{formatScore(model.score)}）
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={styles.compareGrid}>
        {[
          { side: "A", model: left, rank: leftRank, color: leftColor, other: right, eff: leftEfficiency },
          { side: "B", model: right, rank: rightRank, color: rightColor, other: left, eff: rightEfficiency },
        ].map(({ side, model, rank, color, other, eff }) => {
          const isWinner = model.score > other.score;
          return (
            <article key={side} className={styles.compareCard} style={{ borderTopColor: color }}>
              <div className={styles.compareCardHead}>
                <span className={styles.compareRank}>#{String(rank).padStart(2, "0")}</span>
                {isWinner && (
                  <span className={styles.compareWinner}>
                    <Trophy size={12} /> 分数领先
                  </span>
                )}
              </div>
              <div className={styles.compareIdentity}>
                <ProviderMark provider={model.provider} size={26} />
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
                  <dd>{formatCost(model.cost)}</dd>
                </div>
                <div>
                  <dt>相对成本</dt>
                  <dd>{formatRatio(model.cost, other.cost)}</dd>
                </div>
                <div>
                  <dt>单位成本得分</dt>
                  <dd>{eff !== null ? `${eff.toFixed(1)} / $` : "—"}</dd>
                </div>
                <div>
                  <dt>API 状态</dt>
                  <dd>{model.publicApi === false ? "无公开 API" : model.publicApi === true ? "公开 API" : "—"}</dd>
                </div>
              </dl>
            </article>
          );
        })}
      </div>

      <div className={styles.compareVerdict}>
        <strong>正面结论：</strong>
        {scoreDiff === 0 ? (
          <span>
            <b>{left.name}</b> 与 <b>{right.name}</b> 在 {metric} 上分数持平（{formatScore(left.score)}）
            {left.cost && right.cost && left.cost !== right.cost ? `；成本方面 ${left.cost < right.cost ? left.name : right.name} 更具优势。` : "。"}
          </span>
        ) : (
          <span>
            <b>{scoreDiff > 0 ? left.name : right.name}</b> 在 {metric} 上领先{" "}
            <b>+{formatScore(Math.abs(scoreDiff))}</b> 分（
            {Math.min(left.score, right.score) === 0 ? "—" : `${(Math.abs(scoreDiff / Math.min(left.score, right.score)) * 100).toFixed(1)}%`}）；
            成本对比：{left.name} 相对 {right.name} {formatRatio(left.cost, right.cost)}。
          </span>
        )}
      </div>
    </div>
  );
}
