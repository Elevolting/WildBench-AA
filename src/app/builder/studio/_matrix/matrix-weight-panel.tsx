import { useState, type KeyboardEvent } from "react";
import { numericText, parseDecimalNumber } from "../../../../shared/ranking-number";
import { isScoreMeasure, type WeightedRowResult } from "../../weighted-ranking";
import { matrixWeightTrial } from "./matrix-weight-trial";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import styles from "./matrix-weight-panel.module.css";

type Item = NonNullable<ReturnType<typeof matrixWeightTrial>>["items"][number];

function points(score: number | null) {
  if (score === null) return "未计分";
  const rounded = Number(score.toPrecision(8));
  return rounded === score ? String(score) : "≈" + rounded;
}

function standing({ score, rank }: Item["before"]) {
  return rank === null ? "未计分" : "第 " + rank + " 名 · " + points(score);
}

function TrialRow({ visuals, item }: { visuals: MatrixVisuals; item: Item }) {
  const { draft, publication, previewLabels } = visuals;
  const { before, after, originalIndex, newlyAhead, noLongerAhead } = item;
  const source = publication.visibleIndices[originalIndex];
  const names = (indices: number[]) => indices.slice(0, 2).map(i => previewLabels[i]).join("、")
    + (indices.length > 2 ? " 等 " + indices.length + " 项" : "");
  return <section className={styles.row} data-trial-row-id={draft.rowIds?.[source] ?? "source-" + source}
    data-before-rank={before.rank ?? ""} data-after-rank={after.rank ?? ""}
    data-before-score={before.score ?? ""} data-after-score={after.score ?? ""}>
    <h4>{previewLabels[originalIndex]}</h4>
    <strong>{standing(before)} → {standing(after)}</strong>
    {before.rank !== null && after.rank !== null && <>
      <p>领先此模型的项数：{before.rank - 1} → {after.rank - 1}</p>
      {noLongerAhead.length > 0 && <p>不再排在前面：{names(noLongerAhead)}</p>}
      {newlyAhead.length > 0 && <p>新排在前面：{names(newlyAhead)}</p>}
      {!newlyAhead.length && !noLongerAhead.length && <p>排在前面的模型没有变化。</p>}
    </>}
    {after.rank === null && <p>试算后{after.columns.some(c => c.state === "incomplete")
      ? "未满足完整计分条件。" : "没有正权重的实测值。"}</p>}
    <ul>{before.columns.map(({ index, contribution, state, weight }) => {
      const next = after.columns[index];
      if (state === "metadata" || (weight === 0 && next.weight === 0)) return null;
      return <li key={index} data-trial-column={index} data-before-contribution={contribution ?? ""}
        data-after-contribution={next.contribution ?? ""}>
        {publication.previewSpec.measures[index].label} · 贡献 {points(contribution)} → {points(next.contribution)}
      </li>;
    })}</ul>
  </section>;
}

function guardRepeat(event: KeyboardEvent<HTMLElement>) {
  if ((event.key === "Enter" || event.key === " ") &&
      (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
}

// This component only lives inside an open analysis dialog for one publication.
// Deliberately accept no editor, persistence, presentation or export callbacks.
export function MatrixWeightPanel({ visuals, primary, secondary }: {
  visuals: MatrixVisuals; primary: WeightedRowResult; secondary: WeightedRowResult | null;
}) {
  const { publication, draft } = visuals;
  const { effectiveWeights, previewSpec } = publication;
  const [index, setIndex] = useState(previewSpec.measures.findIndex(isScoreMeasure));
  const [raw, setRaw] = useState<string | null>(null);
  if (index < 0) return null;
  const original = effectiveWeights[index];
  const text = raw ?? String(original);
  const weight = parseDecimalNumber(numericText(text));
  const invalid = weight === null || weight < 0 || weight > 100;
  const changed = !invalid && weight !== original;
  const result = changed ? matrixWeightTrial(visuals, index, weight, secondary ? [primary, secondary] : [primary]) : null;
  const measure = previewSpec.measures[index];
  return <details id="studio-matrix-trial" className={styles.trial}>
    <summary id="studio-matrix-trial-toggle" onKeyDown={guardRepeat}>权重试算 · 仅本次查看</summary>
    <p>只改一项，其余权重不变。按全部可见模型的综合分排名，同分并列。试算不写入作品，关闭拆解窗口后重置。</p>
    <div className={styles.fields}>
      <label>试算指标
        <select id="studio-matrix-trial-column" value={index} data-column-id={draft.columnIds?.[index] ?? "column-" + index}
          onChange={event => { setIndex(Number(event.currentTarget.value)); setRaw(null); }}>
          {previewSpec.measures.map((column, i) => isScoreMeasure(column)
            ? <option key={i} value={i}>{column.label}</option> : null)}
        </select>
      </label>
      <label>临时权重
        <input id="studio-matrix-trial-weight" type="text" inputMode="decimal" value={text}
          aria-invalid={invalid} aria-describedby={invalid ? "studio-matrix-trial-issue" : undefined}
          onChange={event => setRaw(event.currentTarget.value)} />
      </label>
      <button type="button" id="studio-matrix-trial-reset" onKeyDown={guardRepeat}
        onClick={() => setRaw(null)}>还原</button>
    </div>
    <div aria-live="polite">
      {invalid ? <p id="studio-matrix-trial-issue">请输入 0–100 的完整数字。</p>
        : changed && !result ? <p>榜单已变更，请重新打开。</p>
        : <p>{measure.label} · {measure.better === "higher" ? "越高越好" : "越低越好"} · 原权重 {original}{result && <> → {weight}</>}</p>}
      {result && <>
        {result.normalizedBefore !== result.normalizedAfter &&
          <p id="studio-matrix-trial-method">{result.normalizedBefore ? "归一化 → 原值直算" : "原值直算 → 归一化"}
            。计分方式已变，分值和贡献不可直接相减。</p>}
        <div className={styles.results}>{result.items.map(item =>
          <TrialRow key={item.originalIndex} item={item} visuals={visuals} />)}</div>
      </>}
    </div>
  </details>;
}
