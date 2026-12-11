import { ArrowUpDown } from "lucide-react";
import { ModelAttributionMark } from "./model-attribution-mark";
import { formatScore, formatSecondaryValue, type RankedModel, type RankingDataset } from "./model-ranking";
import { serviceLabel, taskMeasures } from "./ranking-browser-state";
import { hasMeasurementEdit } from "./score-measurement";
import styles from "./builder.module.css";
import table from "./published-ranking-table.module.css";

export type RankingSort = "score-desc" | "score-asc" | "cost-asc" | "cost-desc";
export type PublishedModel = RankedModel & { color: string; selectionKey: string };
export type ComparisonSide = "left" | "right";

interface Props {
  rows: PublishedModel[];
  dataset: RankingDataset;
  ranks: ReadonlyMap<number, number>;
  position: (score: number) => number;
  provider: string | null;
  left: string;
  right: string;
  order: RankingSort | null;
  sort: (axis: "score" | "cost") => void;
  choose: (side: ComparisonSide, key: string) => void;
}

export function PublishedRankingTable({ rows, dataset, ranks, position, provider, left, right, order, sort, choose }: Props) {
  function direction(axis: "score" | "cost") {
    if (order === axis + "-asc") return "ascending";
    if (order === axis + "-desc") return "descending";
    return undefined;
  }
  return <div className={table.scroll}><table id="builder-ranking" className={table.table} aria-label="排行榜">
    <thead><tr>
      <th scope="col">排名</th><th scope="col">模型与厂商</th>
      <th scope="col" aria-sort={direction("score")}><button id="builder-sort-score" type="button" className={styles.sortBtn} onClick={() => sort("score")}>{dataset.metric} <ArrowUpDown size={13} /></button></th>
      <th scope="col" aria-sort={direction("cost")}><button id="builder-sort-cost" type="button" className={styles.sortBtn} onClick={() => sort("cost")}>{dataset.costLabel ?? "每任务成本（USD）"} <ArrowUpDown size={13} /></button></th>
      <th scope="col">每任务耗时（分钟）</th><th scope="col">API 状态</th><th scope="col" data-export-exclude="true">加入 PK</th>
    </tr></thead>
    <tbody>{rows.map(model => {
      const origin = model.originalMeasurement;
      const edited = hasMeasurementEdit(model);
      const distinctOrigin = origin && (origin.source !== dataset.source || origin.sourceUrl !== dataset.sourceUrl);
      return <tr key={model.rowId ?? model.selectionKey} data-row-id={model.rowId} data-model={model.name} data-dimmed={provider !== null && provider !== model.provider}>
      <td className={styles.placement}>{String(ranks.get(model.score)).padStart(2, "0")}</td>
      <th scope="row"><div className={table.identity}><ModelAttributionMark model={model} size={22} /><div className={styles.model}>
        <strong>{serviceLabel(model)}</strong><span>{model.provider}{model.votes !== undefined && ` · ${model.votes.toLocaleString("en-US")} 票`}</span>
      </div></div></th>
      <td><div className={styles.score}><span className={styles.track} aria-hidden="true"><span className={styles.bar} data-texture={model.publicApi === false}
        style={{ marginLeft: Math.min(position(0), position(model.score)) + "%", width: Math.abs(position(model.score) - position(0)) + "%", backgroundColor: model.color }} /></span>
        <strong>{formatScore(model.score)}{model.ci !== undefined && <span className={styles.ciMeta}>±{model.ci}</span>}</strong></div>
        {origin && (edited || distinctOrigin) && <small>
          {edited && <>已编辑 · 原始分数 {origin.score} · 原始副轴值 {origin.cost ?? "—"} </>}
          {origin.sourceUrl === "#" ? distinctOrigin && <>来源：{origin.source}</>
            : <a href={origin.sourceUrl} target="_blank" rel="noreferrer">{distinctOrigin ? origin.source : "原始出处"} ↗</a>}
        </small>}</td>
      <td className={styles.cost}>{formatSecondaryValue(model.cost, dataset.costLabel)}</td>
      <td>{taskMeasures(model, dataset).minutes ?? "—"}</td>
      <td><span className={`${styles.apiBadge} ${model.publicApi === false ? styles.apiBadgePrivate : ""}`}>{model.publicApi === false ? "无公开 API" : model.publicApi ? "公开 API" : "—"}</span></td>
      <td data-export-exclude="true"><div className={table.pick}>{(["left", "right"] as const).map(side =>
        <button key={side} type="button" data-testid={`pk-${side}-${model.selectionKey}`} className={styles.chipBtn}
          aria-label={`选 ${serviceLabel(model)} 为模型 ${side === "left" ? "A" : "B"}`} aria-pressed={(side === "left" ? left : right) === model.selectionKey}
          onClick={() => choose(side, model.selectionKey)}>{side === "left" ? "A" : "B"}</button>)}</div></td>
      </tr>;
    })}</tbody>
  </table></div>;
}
