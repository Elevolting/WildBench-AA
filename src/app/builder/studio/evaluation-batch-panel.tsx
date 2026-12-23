import { createContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type {
  EvaluationCell, EvaluationReceipt, EvaluationTarget, EvaluationUndoPreview,
} from "../../../shared/evaluation-batch";
import type { Quantity } from "../../../shared/evaluation-quantities";
import type { WorkSummary } from "../../../shared/work-library";
import { hasUnsavedChanges, warnUntilSaved } from "../use-unsaved-warning";
import { joinedHeaders } from "../work-session-headers";
import {
  awaiting, batchHistory, BatchRejected, prepareBatch, readBatch, submitBatch, undoPreview, type Pending,
} from "./evaluation-batch-client";
import type { HistoryReceipt } from "./work-history-client";
import styles from "./evaluation-import-panel.module.css";
import panel from "./work-history-panel.module.css";

export const fieldNames = { score: "质量分", cost: "成本", latencyMs: "耗时" };
const reasons = {
  applied: "更新原榜", recorded: "仅记评测", keep: "保留", unchanged: "未变化",
  addition: "新增仅预览", conflict: "保留手改", reverted: "撤去批次",
};

export const BatchContext = createContext<{
  staged: Set<string>; stage: (target: EvaluationTarget) => void; locked: boolean;
}>({ staged: new Set(), stage: () => {}, locked: true });

function value(quantity: Quantity | null, unit = "") {
  if (quantity === null) return "无记录";
  if (quantity.state === "measured") return quantity.value + (unit ? " " + unit : "");
  return quantity.state === "missing" ? "缺测" : "未参评";
}

export function Cells({ cells, costUnit, latencyUnit, reversal = false }: { cells: EvaluationCell[]; costUnit?: string; latencyUnit?: string; reversal?: boolean }) {
  const [page, setPage] = useState(0);
  const start = page * 30;
  return <>
    <div className={styles.sheet} role="region" aria-label="逐项批次记录，可左右滚动" tabIndex={0}>
      <table>
        <thead><tr><th>行 ID · 端点 / 档位</th><th>字段</th><th>选择</th><th>{reversal ? "核对记录 / 还原目标" : "原值 → 此次值"}</th><th>{reversal ? "被撤批文件来源" : "文件来源"}</th></tr></thead>
        <tbody>{cells.slice(start, start + 30).map(cell => {
          const unit = cell.field === "latencyMs" ? "ms" : cell.field === "cost" ? costUnit : "";
          return <tr key={JSON.stringify([cell.rowId, cell.field])} data-row-id={cell.rowId} data-field={cell.field}
            data-state={cell.incoming?.state} data-accepted={cell.accepted}>
            <td><bdi>{cell.rowId}</bdi> · {cell.endpoint} / {cell.effort}</td>
            <td>{fieldNames[cell.field]}</td>
            <td>{cell.accepted ? "接受" : "跳过"} · {reversal && cell.reason === "conflict" ? "后续值、身份或测量记录变化／缺失" : reasons[cell.reason]}</td>
            <td>{reversal && !cell.accepted ? <>
              <div>核对记录：{value(cell.before, unit)}</div>
              <div>拟还原值：{value(cell.incoming, unit)}（未应用）</div>
            </> : <>{value(cell.before, unit)} → {value(cell.incoming, unit)}</>}
              {cell.original && <div>{reversal ? "被撤批文件原值：" : "文件原值："}{value(cell.original, latencyUnit)}</div>}</td>
            <td>第 {cell.line} 行 · <bdi>{cell.source}</bdi></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    {cells.length > 30 && <div className={panel.controls}>
      <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>上一页记录</button>
      <span>第 {start + 1}–{Math.min(start + 30, cells.length)} 项，共 {cells.length} 项</span>
      <button type="button" disabled={start + 30 >= cells.length} onClick={() => setPage(page + 1)}>下一页记录</button>
    </div>}
  </>;
}

type Props = {
  library: string; list: WorkSummary[]; locked: boolean; children: ReactNode;
  afterRecovery: (work: WorkSummary, receipt: HistoryReceipt) => Promise<void>;
  writing: (busy: boolean) => void;
  clearPreview: () => void;
};

export function EvaluationBatchPanel({ children, library, list, locked, writing, afterRecovery, clearPreview }: Props) {
  const active = useRef(false);
  const running = useRef(false);
  const [targets, setTargets] = useState<EvaluationTarget[]>([]);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState<Pending>();
  const [uncertain, setUncertain] = useState(false);
  const [history, setHistory] = useState<EvaluationReceipt[]>();
  const [receipt, setReceipt] = useState<EvaluationReceipt>();
  const [undo, setUndo] = useState<EvaluationUndoPreview>();
  const [query, setQuery] = useState("");
  const [hints, setHints] = useState(() => {
    try { return awaiting(library); } catch { return []; }
  });
  const reversible = undo?.cells.filter(cell => cell.accepted).length ?? 0;
  const staged = new Set(targets.map(t => t.review.id));
  const block = locked || busy || uncertain;
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  function current() {
    return active.current && !!library && joinedHeaders()["X-WildBench-Library"] === library;
  }

  function stage(target: EvaluationTarget) {
    if (!current() || block || staged.has(target.review.id) || target.review.library !== library) return;
    if (targets.length >= 20) return setIssue("一次最多选择 20 份作品。");
    setTargets([...targets, target]);
    setUndo(undefined);
    setReceipt(undefined);
    setPending(undefined);
    setIssue("");
    setStatus("已加入待提交批次，尚未写入。可换作品或文件继续选择。");
  }

  async function run(action: () => Promise<void>, write = false) {
    if (!current() || running.current) return;
    if (write && (locked || hasUnsavedChanges())) return setIssue("请先处理当前未保存的修改。");
    running.current = true;
    setBusy(true);
    setIssue("");
    setStatus(write ? "正在提交，等待工作库回执…" : "正在核对…");
    const release = write ? warnUntilSaved() : undefined;
    if (write) writing(true);
    try {
      await action();
    } catch (error) {
      if (!current()) return;
      setStatus("");
      if (error instanceof BatchRejected && write) {
        setTargets([]);
        setUndo(undefined);
        setPending(undefined);
        setUncertain(false);
        clearPreview();
      }
      setIssue(error instanceof Error ? error.message : "暂时无法核对批次。");
    } finally {
      release?.();
      running.current = false;
      setBusy(false);
      if (write) writing(false);
    }
  }

  async function committed(result: EvaluationReceipt, batchId: string) {
    if (!current()) return;
    setTargets([]);
    clearPreview();
    setHistory(undefined);
    setQuery(result.batchId);
    setUndo(undefined);
    setReceipt(result);
    setUncertain(false);
    setHints(prior => prior.filter(h => h.batchId !== batchId));
    setStatus("已核实批次 " + result.batchId + "。回执对应当时版本，不代表当前最新版。");
    try {
      for (const target of result.targets) {
        if (target.acceptedVersion === null || !current()) continue;
        const work = list.find(w => w.id === target.id);
        if (!work || work.kind !== "ranking" || work.version < target.baseVersion || locked) throw new Error();
        // The center can have a fresh listing while the editor still shows the old revision.
        await afterRecovery(work, { id: work.id, version: target.acceptedVersion,
          head: target.acceptedVersion, restoredFrom: target.baseVersion });
      }
    } catch { setIssue("回执已核实，但未能更新目录。请先刷新工作库，不必重新导入。"); }
  }

  async function send(existing?: Pending, reversal?: EvaluationUndoPreview) {
    const request = existing ?? await (reversal
      ? prepareBatch({ library, operationId: crypto.randomUUID(), baseVersion: reversal.baseVersion }, reversal)
      : prepareBatch({ library, batchId: crypto.randomUUID(), targets }));
    if (!current()) return;
    setPending(request);
    setReceipt(undefined);
    setUndo(undefined);
    setUncertain(true);
    await committed(await submitBatch(request), request.batchId);
  }

  // A failed lookup must not leave the previous undo actionable. Keep
  // pending write verification and staged imports separate from browsing.
  function clearRead() {
    setReceipt(undefined);
    setUndo(undefined);
  }

  function view(result?: EvaluationReceipt) {
    setIssue("");
    setPending(undefined);
    setUndo(undefined);
    setReceipt(result);
    setQuery(result?.batchId ?? "");
    setStatus(result ? "历史回执 · 仅查看" : "");
  }

  return <>
    <BatchContext.Provider value={{ staged, stage, locked: block }}>{children}</BatchContext.Provider>
    <section id="evaluation-batch" className={styles.batch} aria-busy={busy} aria-label="评测批次">
      <h3>待提交 · {targets.length} 份作品</h3>
      {locked && <p>工作库忙或有待稿，暂不能提交。</p>}
      {targets.map(({ review, accept, fileDigest }) => {
        const rows = new Map(review.rows.map(row => [row.rowId, row]));
        return <section key={review.id} data-staged-id={review.id}>
          <div className={panel.controls}>
            <strong>{review.id} · v{review.version} · 勾选 {accept.length} 项</strong>
            <button type="button" disabled={block}
              onClick={() => setTargets(targets.filter(t => t.review.id !== review.id))}>移除</button>
          </div>
          <details><summary>核对本次选择 · 文件 SHA-256 {fileDigest.slice(0, 12)}…</summary>
            {accept.map(choice => {
              const row = rows.get(choice.rowId)!;
              const unit = choice.field === "latencyMs" ? "ms" : choice.field === "cost" ? review.costUnit : "";
              return <p key={JSON.stringify([choice.rowId, choice.field])}>
                <bdi>{row.rowId}</bdi> · {row.endpoint} / {row.effort} · {fieldNames[choice.field]}：
                {value(row[choice.field]!, unit)}{choice.override && " · 手改冲突已确认"}
              </p>;
            })}
          </details>
        </section>;
      })}
      {!!targets.length && <>
        <p>仅提交上述作品，一份失败则整批不写入。工作库会记录映射、文件摘要、已映射的测量、来源与跳过项。
          导入记录需要库格式 9 或更高。低于 9 时，确认写入会升级；请先整库备份，旧程序可能无法打开升级后的库。</p>
        <div className={panel.controls}>
          <button type="button" id="evaluation-submit" disabled={block}
            onClick={e => { if (e.detail < 2) void run(() => send(), true); }}>确认写入这 {targets.length} 份作品</button>
        </div>
      </>}
      {status && <p id="evaluation-batch-status" role="status">{status}</p>}
      {issue && <p id="evaluation-batch-error" role="alert">{issue}</p>}
      {pending && <>
        <p id="evaluation-operation">原请求 {pending.batchId}
          {uncertain && " · 未核实结果。请先核对；重提仅发送相同操作。关闭后仅保留本机查询标识和摘要。"}</p>
        <div className={panel.controls}>
          <button type="button" id="evaluation-check" disabled={busy} onClick={() => void run(async () => {
            await committed(await readBatch(library, pending.batchId, pending.digest), pending.batchId);
          })}>核对原批次</button>
          <button type="button" id="evaluation-retry" disabled={busy || locked}
            onClick={e => { if (e.detail < 2) void run(() => send(pending), true); }}>原批次重提</button>
        </div>
      </>}
      {hints.map(hint => <button type="button" key={hint.batchId} disabled={block || !!targets.length}
        onClick={() => void run(async () => {
          setPending(undefined);
          await committed(await readBatch(library, hint.batchId, hint.digest), hint.batchId);
        })}>核对上次未确认的 {hint.batchId}</button>)}
      <h3>历史批次</h3>
      <div className={panel.controls}>
        <button type="button" id="evaluation-history" disabled={busy || uncertain} onClick={() => void run(async () => {
          clearRead();
          setHistory(undefined);
          const result = await batchHistory(library);
          setHistory(result);
          view();
          if (!result.length) setStatus("尚无已完成的评测批次。");
        })}>读取最近批次</button>
        {history && !!history.length && <select aria-label="最近 20 个批次" id="evaluation-history-select"
          disabled={busy || uncertain} value={receipt?.batchId ?? ""}
          onChange={e => view(history.find(r => r.batchId === e.target.value))}>
          <option value="">请选择批次</option>
          {history.map(r => <option key={r.batchId} value={r.batchId}>{r.batchId} · {r.createdAt}</option>)}
        </select>}
        <label>批次 ID <input type="text" value={query} disabled={busy || uncertain}
          onChange={e => {
            clearRead();
            setIssue("");
            setStatus("");
            setQuery(e.target.value);
          }} /></label>
        <button type="button" disabled={busy || uncertain || !query.trim()}
          onClick={() => void run(async () => {
            clearRead();
            view(await readBatch(library, query.trim()));
          })}>按 ID 查询</button>
      </div>
      {receipt && <div id="evaluation-receipt" key={receipt.batchId} data-batch-id={receipt.batchId}>
        <h3>{receipt.kind === "import" ? "评测导入" : "撤去批次 " + receipt.undoOf} · {receipt.batchId}</h3>
        <p>{receipt.createdAt} · 请求 SHA-256 {receipt.requestDigest}</p>
        {receipt.kind === "undo" && <p>下表来源指被撤批文件，不是撤批后保留的评测来源。</p>}
        {receipt.targets.map(target => {
          const count = target.cells.filter(cell => cell.accepted).length;
          return <section key={target.id} data-target-id={target.id}>
            <strong>{target.id} · v{target.baseVersion} → {target.acceptedVersion ? "v" + target.acceptedVersion : "无新版本"}</strong>
            <p>接受 {count} 项 · 跳过 {target.cells.length - count} 项</p>
            <p>{target.format.toUpperCase()} 文件 SHA-256 {target.fileDigest}</p>
            <details><summary>列映射、单位与方向</summary>
              <p>{JSON.stringify(target.mapping)}</p><p>{JSON.stringify(target.settings)}</p>
            </details>
            <Cells cells={target.cells} reversal={receipt.kind === "undo"} costUnit={target.settings.costUnit} latencyUnit={target.settings.latencyUnit} />
            {receipt.kind === "import" && target.acceptedVersion !== null &&
              <button type="button" disabled={block || !!targets.length} data-undo={target.id}
                onClick={e => { if (e.detail < 2) void run(async () => {
                  setUndo(undefined);
                  const plan = await undoPreview(library, receipt.batchId, target.id);
                  setStatus(plan.undone ? "此作品已撤去该批次。" : "请核对撤去的字段。");
                  if (!plan.undone) setUndo(plan);
                }); }}>预览撤去此作品的批次效果</button>}
          </section>;
        })}
      </div>}
      {undo && <section id="evaluation-undo">
        <h3>只撤去 {undo.id} 的批次 {undo.batchId}</h3>
        {reversible > 0 ?
          <p>基于 v{undo.baseVersion} 另建 v{undo.baseVersion + 1}，只撤去 {reversible} 项，跳过 {undo.cells.length - reversible} 项冲突。保留其他字段和旧版。</p> :
          <p role="alert">目标字段存在后续值、参评身份或测量记录的变化／缺失。没有可撤去项，不会另建版本。</p>}
        <p>下表来源指被撤批文件，不是撤批后保留的评测来源。</p>
        <Cells cells={undo.cells} reversal
          latencyUnit={receipt?.targets.find(t => t.id === undo.id)?.settings.latencyUnit}
          costUnit={receipt?.targets.find(t => t.id === undo.id)?.settings.costUnit} />
        <div className={panel.controls}>
          <button type="button" disabled={busy} onClick={() => { setUndo(undefined); setStatus(""); }}>取消撤去</button>
          <button type="button" id="evaluation-undo-confirm" disabled={!reversible || block || !!targets.length}
            onClick={e => { if (e.detail < 2) void run(() => send(undefined, undo), true); }}>确认撤去并另建版本</button>
        </div>
      </section>}
    </section>
  </>;
}
