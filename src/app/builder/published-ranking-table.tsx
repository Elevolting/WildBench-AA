import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight } from "lucide-react";
import { ModelAnalysisCard, type AnalysisSelection } from "./_overview/model-analysis-card";
import { TaskQuote } from "./_overview/task-quote";
import { ModelAttributionMark } from "./model-attribution-mark";
import { formatScore, type RankingDataset } from "./model-ranking";
import { rankingLabelFor, serviceLabel, taskReader } from "../../shared/ranking-query";
import { hasIdentityChange, hasMeasurementEdit } from "../../shared/score-measurement";
import styles from "./builder.module.css";
import scoreStyles from "./score-chart.module.css";
import table from "./published-ranking-table.module.css";
import type { RankingSort } from "./ranking-publication";
import type { ComparisonSide } from "./_leaderboards/ranking-comparison";
import type { PublishedModel } from "./_overview/ranking-overview-data";

interface Props {
  rows: PublishedModel[];
  allRows: PublishedModel[];
  clear: () => void;
  openComparison: () => void;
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

export function PublishedRankingTable({ rows, allRows, clear, openComparison, dataset, ranks, position, provider, left, right, order, sort, choose }: Props) {
  const [analysis, setAnalysis] = useState<AnalysisSelection | null>(null);
  const readMeasures = taskReader(dataset);
  const labelFor=rankingLabelFor(dataset.models);
  const picks = [left, right].map(key => ({
    key,
    model: key ? allRows.find(row => row.selectionKey === key) : undefined,
    visible: Boolean(key) && rows.some(row => row.selectionKey === key),
  }));
  function direction(axis: "score" | "cost") {
    if (order === axis + "-asc") return "ascending";
    if (order === axis + "-desc") return "descending";
    return undefined;
  }
  function sortIcon(axis: "score" | "cost") {
    const sorted = direction(axis);
    const Indicator = sorted === "ascending" ? ArrowUp : sorted === "descending" ? ArrowDown : undefined;
    return <>
      <ArrowUpDown size={13} aria-hidden="true" className={Indicator ? table.sortCaptureIcon : undefined} />
      {Indicator && <Indicator size={13} aria-hidden="true" className={table.sortActiveIcon} data-export-exclude="true" />}
    </>;
  }
  return <><div className={table.scroll}><table id="builder-ranking" className={table.table} aria-label="排行榜">
    <thead><tr>
      <th scope="col">排名</th><th scope="col">模型与厂商</th>
      <th scope="col" aria-sort={direction("score")}><button id="builder-sort-score" type="button" className={styles.sortBtn} onClick={() => sort("score")}>{dataset.metric} {sortIcon("score")}</button></th>
      <th scope="col" aria-sort={direction("cost")}><button id="builder-sort-cost" type="button" className={styles.sortBtn} onClick={() => sort("cost")}>{dataset.costLabel ?? "每任务成本（USD）"} {sortIcon("cost")}</button></th>
      <th scope="col">每任务耗时（分钟）</th><th scope="col">API 状态</th><th scope="col" data-export-exclude="true">加入 PK</th>
    </tr></thead>
    <tbody>{rows.map(model => {
      const measures = readMeasures(model);
      const providerLabel = model.provider + (model.votes !== undefined ? ` · ${model.votes.toLocaleString("en-US")} 票` : "");
      const origin = model.originalMeasurement;
      const edited = hasMeasurementEdit(model);
      const identity = model.originalIdentity;
      const distinctOrigin = origin && (origin.source !== dataset.source || origin.sourceUrl !== dataset.sourceUrl);
      return <tr key={model.rowId ?? model.selectionKey} data-row-id={model.rowId} data-model={model.name} data-dimmed={provider !== null && provider !== model.provider}>
      <td className={styles.placement}>{String(ranks.get(model.score)).padStart(2, "0")}</td>
      <th scope="row"><button type="button" className={table.identity}
        data-testid={`analysis-${model.selectionKey}`} data-analysis-key={model.selectionKey}
        aria-haspopup="dialog"
        onKeyDown={event => {
          if ((event.key === "Enter" || event.key === " ") &&
              (event.repeat || event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
        }}
        onClick={event => {
          if (event.detail > 1) return;
          // Also give pointer-opened dialogs an exact native return target.
          event.currentTarget.focus({ preventScroll: true });
          setAnalysis({ model, dataset, trigger: event.currentTarget });
        }}>
        <span className="sr-only" data-export-exclude="true">查看模型分析</span>
        <ModelAttributionMark model={model} size={22} />
        <span className={styles.model}>
          <strong>{labelFor(model)}</strong>{" "}<span>{providerLabel}</span>
        </span>
        <ChevronRight size={14} aria-hidden="true" data-export-exclude="true" />
      </button></th>
      <td><div className={styles.score}><span className={styles.track} aria-hidden="true"><span className={scoreStyles.bar} data-texture={model.publicApi === false}
        style={{ marginLeft: Math.min(position(0), position(model.score)) + "%", width: Math.abs(position(model.score) - position(0)) + "%", backgroundColor: model.color }} /></span>
        <strong>{formatScore(model.score)}{model.ci !== undefined && <span className={styles.ciMeta}>±{model.ci}</span>}</strong></div>
        {origin && (edited || distinctOrigin || identity) && <small>
          {identity && <>原配置：{serviceLabel(identity)} · {identity.provider}。
            {hasIdentityChange(model) && (origin.ci !== undefined || origin.votes !== undefined) && "配置已变更，未沿用原区间与票数。"} </>}
          {edited && <>已编辑 · 原始分数 {origin.score} · 原始副轴值 {origin.cost ?? "—"} </>}
          {origin.sourceUrl === "#" ? distinctOrigin && <>来源：{origin.source}</>
            : <a href={origin.sourceUrl} target="_blank" rel="noreferrer">{distinctOrigin ? origin.source : "原始出处"} ↗</a>}
        </small>}</td>
      <td className={styles.cost}><TaskQuote model={model} dataset={dataset} measures={measures} /></td>
      <td>{measures.minutes ?? "—"}</td>
      <td><span className={`${styles.apiBadge} ${model.publicApi === false ? styles.apiBadgePrivate : ""}`}>{model.publicApi === false ? "无公开 API" : model.publicApi ? "公开 API" : "—"}</span></td>
      <td data-export-exclude="true"><div className={table.pick}>{(["left", "right"] as const).map(side =>
        <button key={side} type="button" data-testid={`pk-${side}-${model.selectionKey}`} className={styles.chipBtn}
          aria-label={`选 ${labelFor(model)} 为模型 ${side === "left" ? "A" : "B"}`} aria-pressed={(side === "left" ? left : right) === model.selectionKey}
          onClick={() => choose(side, model.selectionKey)}>{side === "left" ? "A" : "B"}</button>)}</div></td>
      </tr>;
    })}</tbody>
  </table></div>
  {analysis && <ModelAnalysisCard selection={analysis} dataset={dataset} rows={rows} ranks={ranks}
    dismiss={() => setAnalysis(null)} />}
  {(left || right) && <div id="builder-pk-selection" className={table.selection} data-export-exclude="true">
    <div className={table.pair} aria-live="polite">
      {picks.map(({ key, model, visible }, index) => (
        <div key={index} id={index === 0 ? "builder-pk-left" : "builder-pk-right"} className={table.slot}>
          <strong>{index === 0 ? "A" : "B"}</strong>
          {model ? <span title={labelFor(model)}>{labelFor(model)} · {model.provider}</span> : <span>{key ? "模型已移除" : "待选择"}</span>}
          {model && !visible && <em>当前范围外</em>}
        </div>
      ))}
    </div>
    <button id="builder-pk-clear" type="button" className={styles.chipBtn} onClick={clear}>清除选择</button>
    <button id="builder-pk-open" type="button" className={styles.presetApplyBtn} disabled={!picks.every(pick => pick.visible)}
      onClick={openComparison}>打开 PK</button>
  </div>}
  </>;
}
