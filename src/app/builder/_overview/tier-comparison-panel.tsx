import type { RankingDataset } from "../../../shared/ranking";
import type { PublishedModel } from "./ranking-overview-data";
import { tierComparison } from "./tier-comparison";
import styles from "./model-analysis-card.module.css";

const reasons = {
  ambiguous: "同一档位有多个候选，无法确定要比较的两条记录。",
  edited: "数值或配置有改动，不用修改后的记录计算档位差。",
  mismatch: "两档的模型版本、配置或评测口径不一致，不能直接比较。",
  unverified: "缺少可核对的档位或身份信息，不能直接比较。",
};

function signed(value: number) {
  const display = Number(value.toPrecision(12));
  return (display === value ? "" : "≈") + (value > 0 ? "+" : "") + display;
}

export function TierComparisonPanel({ model, rows, dataset }: {
  model: PublishedModel;
  rows: readonly PublishedModel[];
  dataset: RankingDataset;
}) {
  if (!model.originalMeasurement?.evaluation) return null;
  const result = tierComparison(dataset, rows, model);
  return <section id="builder-tier-comparison" className={styles.record}
    aria-labelledby="builder-tier-heading" data-state={result.state}>
    <h3 id="builder-tier-heading">推理档位 · low 与 max</h3>
    {result.state !== "ok" ? <p id="builder-tier-status">
      {result.state === "missing" ? "当前名单缺少 " + result.missing + " 档，不能比较。" : reasons[result.state]}
    </p> : <>
      <p id="builder-tier-status">同口径原测 · {dataset.metric}（{result.better === "higher" ? "越高越好" : "越低越好"}）</p>
      {result.low.endpoint !== result.max.endpoint &&
        <p id="builder-tier-endpoints">两档使用不同端点，差异不能只归因于推理档位。</p>}
      <dl className={styles.facts}>
        {(["low", "max"] as const).map(tier => {
          const row = result[tier];
          return <div key={row.rowId} id={"builder-tier-" + tier} data-row-id={row.rowId}
            data-endpoint={row.endpoint} data-score={row.score} data-cost={result.costLabel ? row.cost ?? "" : undefined}>
            <dt>{tier}</dt>
            <dd>
              <p>{row.endpoint}</p>
              <p>{dataset.metric}：{row.score}</p>
              {(result.costLabel || result.low.cost !== null || result.max.cost !== null) &&
                <p>{result.costLabel ?? "原始副轴"}：{row.cost ?? "缺测"}</p>}
            </dd>
          </div>;
        })}
        <div>
          <dt>主指标差（max − low）· {dataset.metric}</dt>
          <dd>
            <strong id="builder-tier-score-delta" data-delta={result.scoreDelta}
              data-better={result.better} title={String(result.scoreDelta)}>{signed(result.scoreDelta)}</strong>
            <p>{result.scoreDelta === 0 ? "两档持平" :
              (result.scoreDelta > 0) === (result.better === "higher") ? "max 更优" : "low 更优"}</p>
          </dd>
        </div>
        {result.costLabel && result.costDelta !== null && <div>
          <dt>{result.costLabel} 差（max − low）</dt>
          <dd id="builder-tier-cost-delta" data-delta={result.costDelta} title={String(result.costDelta)}>
            {signed(result.costDelta)}
          </dd>
        </div>}
      </dl>
      {result.costLabel && result.costDelta === null && <p>成本有缺测，不计算成本差。</p>}
      {!result.costLabel && (result.low.cost !== null || result.max.cost !== null) &&
        <p id="builder-tier-cost-note">原始副轴未能确认统一的币种和计价分母，不计算成本差。</p>}
      {(result.low.score === 0 || (result.costDelta !== null && result.low.cost === 0)) &&
        <p id="builder-tier-zero-note">low 档有基准值为 0。这里只列原值差，不计算相对变化率。</p>}
    </>}
  </section>;
}
