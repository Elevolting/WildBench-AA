import type { EvaluationChoice, EvaluationField, EvaluationTarget } from "../../../shared/evaluation-batch";
import { BatchContext, fieldNames } from "./evaluation-batch-panel";
import { useContext, useEffect, useRef, useState } from "react";
import { sameDocumentValue } from "../../../shared/document-json";
import { previewEvaluationDiff, type EvaluationDiff } from "../../../shared/evaluation-diff";
import type { Quantity, QuantityReview } from "../../../shared/evaluation-quantities";
import type { WorkSnapshot, WorkSummary } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import { readEvaluationTarget } from "./evaluation-target";
import styles from "./evaluation-import-panel.module.css";
import panel from "./work-history-panel.module.css";

const names = { added: "新增", changed: "变更", unchanged: "未变化", conflict: "冲突" };
const size = 30;

function display(q: Quantity, unit = "") {
  return q.state === "measured" ? q.value + unit : q.state === "missing" ? "缺测" : "未参评";
}

type Source = Pick<EvaluationTarget, "mapping" | "settings" | "format" | "fileDigest">;
type Proposal = Omit<EvaluationTarget, "accept">;
type Row = EvaluationDiff["rows"][number];
type SelectCell = (row: Row, field: EvaluationField, conflict?: boolean) => React.ReactNode;

function Change({ row, field, cell, select }: {
  row: Row; field: "score" | "cost"; cell: Row["score"]; select: SelectCell;
}) {
  return <td data-diff={field} data-default={cell.defaultAction} data-change={cell.status}>
    {cell.current === undefined ? "新增" : cell.current ?? "缺测"} → {display(cell.incoming)}
    {cell.manual && <div>手改 · 原测 {cell.recorded ?? "缺测"}</div>}
    {cell.status === "conflict" && <strong>冲突 · 默认保留当前值</strong>}
    {select(row, field, cell.status === "conflict")}
  </td>;
}

function Changes({ diff, proposal }: { diff: EvaluationDiff; proposal: Proposal }) {
  const { staged, stage, locked } = useContext(BatchContext);
  const added = staged.has(diff.id);
  const [accepted, setAccepted] = useState<Map<string, EvaluationChoice>>(() => new Map());
  const select: SelectCell = (row, field, conflict) => {
    if (row.status === "added") return <div>仅预览新增</div>;
    const key = JSON.stringify([row.rowId, field]);
    const checkbox = field === "latencyMs" ? "latency" : field;
    return <label className={styles.choice}>
      <input type="checkbox" data-accept={checkbox} aria-label={row.rowId + " · 接受" + fieldNames[field]}
        disabled={locked || added} checked={accepted.has(key)} onChange={event => {
          const next = new Map(accepted);
          if (event.currentTarget.checked) {
            next.set(key, { rowId: row.rowId, field, ...(conflict ? { override: true } : {}) });
          } else next.delete(key);
          setAccepted(next);
        }} />
      {conflict && row[field === "cost" ? "cost" : "score"]?.incoming.state === "measured"
        ? "明确覆盖手改值" : "接受此项"}
    </label>;
  };
  const [page, setPage] = useState(0);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => { region.current?.focus(); }, []);
  const start = page * size;
  const visible = diff.rows.slice(start, start + size);
  const { counts } = diff;
  return <>
    <p role="status" id="evaluation-diff-status">已核对 {diff.id} · v{diff.version} 快照，预览未写入。
      新增 {counts.added}，变更 {counts.changed}，未变化 {counts.unchanged}，冲突 {counts.conflict}。</p>
    <p>默认保留所有原值。勾选的有效质量分{diff.costUnit && "和成本"}将写入原榜。
      缺测、未参评和耗时只记入批次，不清空原榜。新增行仅供预览；文件来源未经验证。</p>
    <div className={styles.sheet} role="region" tabIndex={0} ref={region} aria-label="逐行差异，可左右滚动">
      <table id="evaluation-diff">
        <caption>差异 · 第 {start + 1}–{start + visible.length} 条，共 {diff.rows.length} 条</caption>
        <thead><tr>
          <th scope="col">状态 / 行 ID</th><th scope="col">端点 / 推理档位</th><th scope="col">质量分：当前 → 文件</th>
          {diff.costUnit && <th scope="col">成本：当前 → 文件（{diff.costUnit}）</th>}
          <th scope="col">文件耗时</th><th scope="col">原测来源</th><th scope="col">文件来源</th>
        </tr></thead>
        <tbody>{visible.map(row => <tr key={row.rowId} data-row-id={row.rowId} data-change={row.status}>
          <td>{names[row.status]} · <bdi>{row.rowId}</bdi></td>
          <td>{row.endpoint} / {row.effort}</td>
          <Change select={select} row={row} field="score" cell={row.score} />
          {row.cost && <Change select={select} row={row} field="cost" cell={row.cost} />}
          <td data-diff="latency">{display(row.incomingLatencyMs, " ms")}{select(row, "latencyMs")}</td>
          <td data-diff="recorded-source"><bdi>{row.recordedSource ?? "新增"}</bdi>
            {row.recordedSourceUrl && row.recordedSourceUrl !== "#" && <div><bdi>{row.recordedSourceUrl}</bdi></div>}</td>
          <td data-diff="incoming-source"><bdi>{row.incomingSource}</bdi></td>
        </tr>)}</tbody>
      </table>
    </div>
    {diff.rows.length > size && <div className={panel.controls}>
      <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>上一页差异</button>
      <button type="button" disabled={start + size >= diff.rows.length} onClick={() => setPage(page + 1)}>下一页差异</button>
    </div>}
    <div className={panel.controls}>
      <p>本作品勾选 {accepted.size} 项。未勾选项将跳过。</p>
      <button id="evaluation-stage" type="button" disabled={locked || !accepted.size || added}
        onClick={event => {
          if (event.detail < 2) stage({ ...proposal, accept: [...accepted.values()] });
        }}>{added ? "已加入，修改请先移除" : "加入待提交批次"}</button>
    </div>
  </>;
}

export function EvaluationDiffPreview({ library, target, work, review, ack, source }: {
  source: Source;
  library: string; target: WorkSummary; work: WorkSnapshot; review: QuantityReview; ack?: QuantityReview;
}) {
  const request = useRef<AbortController | null>(null);
  const [diff, setDiff] = useState<EvaluationDiff>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  useEffect(() => () => request.current?.abort(), []);

  async function preview() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setIssue("");
    setDiff(undefined);
    try {
      const head = await readEvaluationTarget(library, target, controller.signal);
      if (controller.signal.aborted) return;
      if (joinedHeaders()["X-WildBench-Library"] !== library || !sameDocumentValue(head, work)) {
        throw new Error("目标版本已变。");
      }
      setDiff(previewEvaluationDiff(library, head, review, ack));
    } catch {
      if (!controller.signal.aborted) setIssue("目标版本已变化或无法核实。请关闭预览、刷新目录并重新核对。");
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return <>
    <button id="evaluation-diff-preview" type="button" disabled={busy}
      onClick={event => { if (event.detail < 2) void preview(); }}>
      {busy ? "核对版本中…" : diff ? "重新核对差异" : "核对版本并预览差异"}
    </button>
    {issue && <p role="alert" id="evaluation-diff-error">{issue}</p>}
    {diff && <Changes diff={diff} proposal={{ ...source, review, conversionConfirmed: !!ack && ack === review }} />}
  </>;
}
