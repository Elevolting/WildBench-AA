import { useState } from "react";
import { isAstraPersistentAnalysis } from "./model-analysis-identity";
import type { RankingDataset } from "../../../shared/ranking";
import { changedMeasurement, measurementComparison, measurementHistoryRows, measurementSourcePath, type MeasuredRow } from "./measurement-comparison";
import type { PublishedModel } from "./ranking-overview-data";
import styles from "./measurement-history-panel.module.css";

function HistoryEntry({ row, slot }: { row: MeasuredRow; slot: "first" | "second" }) {
  const identity = row.originalIdentity ?? row;
  const { score, cost, source, sourceUrl, evaluation } = row.originalMeasurement;
  const citation = measurementSourcePath(sourceUrl);
  return <section className={styles.entry} data-history-slot={slot} data-row-id={row.rowId}
    data-score={score} data-cost={cost ?? ""}>
    <h4>{evaluation.date}</h4>
    <strong>{score}</strong>
    <p>{identity.name} · {identity.provider}</p>
    <p>模型版本 {evaluation.modelVersion}</p>
    {identity.endpoint && <p>端点 {identity.endpoint}</p>}
    {identity.serviceTier && <p>服务层级 {identity.serviceTier}</p>}
    {evaluation.reasoningEffort && <p>{!row.originalMeasurement.participant && isAstraPersistentAnalysis(identity, evaluation.reasoningEffort) ?
      "运行模式" : "档位"} {evaluation.reasoningEffort}</p>}
    <p>原测副轴 {cost ?? "缺测"}</p>
    {changedMeasurement(row) && <p>已手改，以上为原测</p>}
    <div className={styles.definition}>
      <b>{evaluation.dataset} · {evaluation.datasetVersion}</b>
      <p>{evaluation.task}</p>
      <p>样本量 {evaluation.sampleCount}</p>
      {evaluation.tools?.map(tool => <p key={tool.id}>{tool.id} · {tool.version} · {tool.mode}</p>)}
      {evaluation.seed !== undefined && <p>种子 {evaluation.seed}</p>}
      {evaluation.sampleRef && <p>样图 {evaluation.sampleRef}</p>}
      <p>来源：{source}{citation && <span className={styles.citation}>{citation}</span>}</p>
    </div>
  </section>;
}

function caption(row: MeasuredRow) {
  const identity = row.originalIdentity ?? row;
  const record = row.originalMeasurement.evaluation;
  return [record.date, identity.name, identity.provider, record.modelVersion, record.dataset,
    record.datasetVersion, identity.endpoint, record.reasoningEffort, row.rowId].filter(Boolean).join(" · ");
}

export function MeasurementHistoryPanel({ dataset, model, rows }: {
  dataset: RankingDataset; model: PublishedModel; rows: readonly PublishedModel[];
}) {
  const [expanded, setExpanded] = useState(false);
  const [peer, setPeer] = useState<MeasuredRow | null>(null);
  if (!model.originalMeasurement?.evaluation) return null;
  const eligible = expanded ? measurementHistoryRows(dataset, rows) : [];
  const options = eligible.some(row => row === model) ? eligible.filter(row => row !== model) : [];
  const result = expanded && peer ? measurementComparison(dataset, rows, model, peer) : null;
  const delta = result?.scoreDelta;
  return <details className={styles.history} id="builder-history"
    onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary id="builder-history-toggle" onKeyDown={event => {
      if ((event.key === "Enter" || event.key === " ") &&
          (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
    }}>跨日期与版本对照</summary>
    {options.length ? <label>选择另一条原测记录
      <select id="builder-history-peer" value={result ? peer?.rowId : ""} onChange={event => {
        setPeer(options.find(row => row.rowId === event.currentTarget.value) ?? null);
      }}>
        <option value="">请选择同榜记录</option>
        {options.map(row => <option value={row.rowId} key={row.rowId}>{caption(row)}</option>)}
      </select>
    </label> : <p>当前可见名单中没有另一条可核对的评测记录。</p>}
    <div aria-live="polite">
      {expanded && peer && !result && <p>这条记录已不在当前名单中，请重新选择。</p>}
      {result && <>
        <p>原测 · {dataset.metric} · {result.better === "lower" ? "越低越好" : "越高越好"}</p>
        <div className={styles.entries}>
          <HistoryEntry row={result.earlier} slot="first" />
          <HistoryEntry row={result.later} slot="second" />
        </div>
        {dataset.costLabel && <p id="builder-history-axis">副轴为当前榜单标注「{dataset.costLabel}」，不据此推断原测单位。</p>}
        {result.sameDisplayOnly && <p id="builder-history-private-source">
          原测链接不同。这里只显示站点与路径，不显示凭据、查询参数或片段。
        </p>}
        {delta == null
          ? <p id="builder-history-reasons">仅列原值，不计算差值：{result.reasons.join("；")}。</p>
          : <p>后一次 − 前一次：
            <strong id="builder-history-delta" data-better={result.better} data-delta={delta} title={String(delta)}>
              {delta > 0 ? "+" : ""}{Number(delta.toPrecision(9))}
            </strong> · {dataset.metric}。只表示这两次原测之差。</p>}
      </>}
    </div>
  </details>;
}
