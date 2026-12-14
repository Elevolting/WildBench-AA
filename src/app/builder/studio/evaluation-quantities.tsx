import { useMemo, useState } from "react";
import type { EvaluationTable, EvaluationMapping, previewEvaluationImport } from "../../../shared/evaluation-import";
import type { EvaluationMatch } from "../../../shared/evaluation-match";
import {
  conversionState, evaluationCostUnit, reviewEvaluationQuantities, type Quantity, type QuantityReview, type QuantitySettings, type EvaluationAdditions,
} from "../../../shared/evaluation-quantities";
import { EvaluationDiffPreview } from "./evaluation-diff-preview";
import type { WorkSnapshot, WorkSummary } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import styles from "./evaluation-import-panel.module.css";
import panel from "./work-history-panel.module.css";

type Props = {
  library: string;
  table: EvaluationTable & { fileDigest: string };
  mapping: EvaluationMapping;
  rows: ReturnType<typeof previewEvaluationImport>;
  work?: WorkSnapshot;
  target?: WorkSummary;
  choices: EvaluationAdditions["rows"];
  matches?: readonly EvaluationMatch[];
};
const directions = [["high", "越高越好"], ["low", "越低越好"]] as const;
const latencyUnits = [["ms", "毫秒（ms）"], ["s", "秒（s）"]] as const;
const costUnits = [["USD/task", "USD / 任务"], ["USD/1M Tokens", "USD / 百万 Token"]] as const;

function display(q: Quantity, suffix = "") {
  if (q.state === "measured") return q.value + suffix;
  return q.state === "not-evaluated" ? "未参评" : "缺测";
}

function ConvertedRows({ review }: { review: QuantityReview }) {
  const [page, setPage] = useState(0);
  const size = 30;
  const first = page * size;
  const visible = review.rows.slice(first, first + size);
  return <>
    <div className={styles.sheet} role="region" tabIndex={0} aria-label="按行核对指标，可左右滚动">
      <table id="evaluation-quantity-rows">
        <caption>指标核对 · 第 {first + 1}–{first + visible.length} 条，共 {review.rows.length} 条</caption>
        <thead><tr>
          <th scope="col">文件行</th><th scope="col">目标行 ID</th>
          <th scope="col">质量分 ↑</th><th scope="col">耗时 ↓</th>
          {review.costUnit && <th scope="col">成本 ↓（{review.costUnit}）</th>}
        </tr></thead>
        <tbody>{visible.map(row => <tr key={row.rowId} data-row-id={row.rowId}>
          <td>{row.line}</td><td><bdi>{row.rowId}</bdi></td>
          <td data-quantity="score" data-state={row.score.state}>{display(row.score)}</td>
          <td data-quantity="latency" data-state={row.latency.state}>
            {display(row.latency, " " + review.unit)}
            {review.unit === "s" && row.latency.state === "measured" && <> → {display(row.latencyMs, " ms")}</>}
          </td>
          {row.cost && <td data-quantity="cost" data-state={row.cost.state}>{display(row.cost)}</td>}
        </tr>)}</tbody>
      </table>
    </div>
    {review.rows.length > size && <div className={panel.controls}>
      <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>上一页指标</button>
      <button type="button" disabled={first + size >= review.rows.length} onClick={() => setPage(page + 1)}>下一页指标</button>
    </div>}
  </>;
}

export function EvaluationQuantities({ library, table, mapping, rows, work, matches, choices, target }: Props) {
  const [settings, setSettings] = useState<QuantitySettings>({});
  const [ack, setAck] = useState<QuantityReview>();
  const result = useMemo(() => {
    const proposed = new Set(choices.map(item => item.rowId));
    if (!work || !matches || matches.length !== rows.length || matches.some((m, i) =>
      m.status !== "matched" && !(m.status === "unknown-model" && proposed.has(rows[i].modelId)))) return;
    try {
      return { review: reviewEvaluationQuantities(table, mapping, settings, {
        library, id: work.id, version: work.version, dataset: work.body.dataset,
      }, { library, id: work.id, version: work.version, table, mapping, rows: choices }) };
    } catch (error) {
      return { issue: error instanceof Error ? error.message : "请核实指标与口径。" };
    }
  }, [choices, library, mapping, matches, rows, settings, table, work]);

  if (!work) return null;
  if (!result) return <p>核实所有行 ID、端点与档位后，再核对指标口径。</p>;
  const review = result.review;
  const status = review && conversionState(review, ack);
  const headings = table.headings.map((name, i) => [name, (i + 1) + " · " + name] as const);
  function select(field: keyof QuantitySettings, title: string, options: readonly (readonly [string, string])[] = headings) {
    const id = "evaluation-unit-" + field;
    return <label htmlFor={id}>{title}
      <select id={id} value={settings[field] ?? ""} onChange={event => {
        const value = event.currentTarget.value;
        setAck(undefined);
        setSettings({ ...settings, [field]: value,
          ...(field === "cost" ? { costDirection: "", costUnit: "", costState: "" } : {}) });
      }}>
        <option value="">{options === headings ? "不映射" : "请选择"}</option>
        {options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>;
  }

  const price = work.body.dataset.costLabel;
  return <section id="evaluation-quantities" aria-labelledby="evaluation-quantities-heading">
    <h3 id="evaluation-quantities-heading">核对指标口径</h3>
    <p>请按文件声明来源。预检按质量分高优、耗时毫秒低优、成本低优核对。
      耗时与参评状态保存在批次评测记录中，不改写原榜任务时长。</p>
    <div className={styles.mapping}>
      {select("scoreDirection", "质量分方向", directions)}
      {select("latencyDirection", "耗时方向", directions)}
      {select("latencyUnit", "耗时原单位", latencyUnits)}
      {select("cost", "成本列（可选）")}
    </div>
    {settings.cost && <>
      <p>目标成本：{price || "未声明"} · {evaluationCostUnit(price) ?? "无法核实计价分母"}</p>
      <div className={styles.mapping}>
        {select("costDirection", "成本方向", directions)}
        {select("costUnit", "成本原单位", costUnits)}
      </div>
    </>}
    <p>可逐项映射状态列：参评、有效、缺测、未参评。缺测或未参评的数值格须留空（JSON 用 null）。
      未映射状态时，数值 0 有效，空值为缺测。未映射成本不代表清空。</p>
    <div className={styles.mapping}>
      {select("scoreState", "质量分状态列")}
      {select("latencyState", "耗时状态列")}
      {settings.cost && select("costState", "成本状态列")}
    </div>
    {result.issue && <p id="evaluation-quantities-error" role="alert">{result.issue}</p>}
    {review && <>
      <ConvertedRows review={review} />
      <p id="evaluation-quantities-status" data-conversion={status} role="status">
        {status === "pending" ? "待确认换算：秒 × 1,000 → 毫秒。" :
          status === "confirmed" ? "已确认本次秒到毫秒的换算。" : "无需换算。"}
        仅预览，未写入。
      </p>
      {review.conversions > 0 && <button type="button" id="evaluation-convert" disabled={status !== "pending"}
        onClick={event => {
          if (event.detail < 2 && joinedHeaders()["X-WildBench-Library"] === library) setAck(review);
        }}>确认 {review.conversions} 项秒换算为毫秒</button>}
      {status !== "pending" && target && <EvaluationDiffPreview key={JSON.stringify(settings)}
        library={library} target={target} work={work} review={review} ack={ack}
        source={{ mapping, settings, format: table.format, fileDigest: table.fileDigest }} />}
    </>}
  </section>;
}
