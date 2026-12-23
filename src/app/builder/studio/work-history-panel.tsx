import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { WorkComparison } from "../../../shared/work-comparison";
import type { WorkSummary } from "../../../shared/work-library";
import { hasUnsavedChanges, warnUntilSaved } from "../use-unsaved-warning";
import motion from "../motion.module.css";
import { retainDialogEntrance } from "../dialog-entry-motion";
import { compareVersions, recoverVersion, type HistoryReceipt } from "./work-history-client";
import styles from "./work-history-panel.module.css";
import { publicCompositionCaption } from "./matrix-public-combination-roster";

type Side = "from" | "to";
const sides: Side[] = ["from", "to"];

function labels(changes: string[]) {
  return changes.length ? changes.join("、") : "未变";
}

function VersionDetails({ comparison: c }: { comparison: WorkComparison }) {
  return <>
    <div className={styles.pair}>{sides.map(side => {
      const info = c[side];
      return <div data-revision={side} key={side}>
        <strong>v{info.version} · {info.title}</strong>
        {info.completeOnly !== null && <p>{info.completeOnly ? "仅完整记录计分" : "按已测项计分"}</p>}
        {info.eventAt && <p>保存时间 {info.eventAt}</p>}
        {info.bodyUpdatedAt && <p>正文时间 {info.bodyUpdatedAt}</p>}
      </div>;
    })}</div>
    <h3>指标 · {c.columns.length}</h3>
    {c.columns.map(column => <section key={column.id} data-revision-column={column.id} data-changes={labels(column.changes)}>
      <strong>{labels(column.changes)}</strong> · {column.id}
      <div className={styles.pair}>{sides.map(side => {
        const col = column[side];
        return <div key={side} data-side={side} data-position={col?.position} data-weight={col?.weight ?? ""}
          data-better={col?.better ?? ""}>
          <b>v{c[side].version}</b>
          {!col ? <p>此版无该指标</p> : <>
            <p>第 {col.position} 列 · {col.label}{col.unit && " · " + col.unit}</p>
            <p>{col.format} · {col.role === "score" ? "计分项" : col.role === "secondary" ? "副轴" : "统计信息"}{col.better && (col.better === "higher" ? " · 越高越好" : " · 越低越好")}</p>
            {col.weight !== null && <p>权重 {col.weight}</p>}
          </>}
        </div>;
      })}</div>
    </section>)}
    <h3>{c.rows.some(pair => pair.from?.composition || pair.to?.composition) ? "参评记录" : "模型"} · {c.rows.length}</h3>
    <p>按行、列 ID 对照两版原值，不跨口径算差。图示参评与综合计分分开。</p>
    {c.rows.map(pair => <section key={pair.id} data-revision-row={pair.id} data-changes={labels(pair.changes)}>
      <strong>{labels(pair.changes)}</strong> · {pair.id}
      <div className={styles.pair}>{sides.map(side => {
        const row = pair[side];
        return <div key={side} data-side={side} data-position={row?.position}>
          <b>v{c[side].version}</b>
          {!row ? <p>此版无该行</p> : <>
            <p>第 {row.position} 行 · {row.name} · {row.provider}{row.hidden && " · 隐藏"}</p>
            {(pair.from?.composition || pair.to?.composition) && <p data-revision-composition="" style={{overflowWrap:"anywhere"}}>
              {row.composition === "withheld" ? "已登记参评配置；含不宜展示的标签，未展开。" :
                row.composition ? publicCompositionCaption(row.composition, row.name) : "此版当前行未登记参评配置"}
            </p>}
            {row.endpoint && <p>端点 {row.endpoint}</p>}
            {row.modelVersion && <p>模型版本 {row.modelVersion}</p>}
            {row.reasoningEffort && <p>推理档位 {row.reasoningEffort}</p>}
            {row.serviceTier && <p>服务层 {row.serviceTier}</p>}
            <p>覆盖 {row.measured}/{row.possible}</p>
            {c.columns.map(column => {
              const col = column[side];
              if (!col) return null;
              const value = row.values[col.position - 1];
              const participant = c.kind === "matrix" ? row.participants[col.position - 1] : undefined;
              return <p key={column.id} data-cell-column={column.id} data-raw={value ?? ""} data-participant={participant}>
                {col.label}：{value === null ? "缺测" : value}{participant !== undefined && (participant ? " · 图示参评" : " · 图示未参评")}
              </p>;
            })}
          </>}
        </div>;
      })}</div>
    </section>)}
  </>;
}

function guardKey(event: KeyboardEvent<HTMLDialogElement>) {
  if ((event.key === "Enter" || event.key === " ") &&
      (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
}

type Props = { library: string; target: WorkSummary; restored: (receipt: HistoryReceipt) => void };

export function WorkHistoryPanel({ library, target, restored }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const active = useRef(false);
  const locked = useRef(false);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [comparison, setComparison] = useState<WorkComparison>();
  const [ack, confirm] = useState(false);
  const [pending, setPending] = useState("");
  const [issue, setIssue] = useState("");
  const [result, setResult] = useState<HistoryReceipt>();
  useLayoutEffect(() => {
    if (!open) return;
    const dialog = modal.current!;
    active.current = true;
    const releaseEntrance = retainDialogEntrance(dialog);
    dialog.showModal();
    return () => {
      releaseEntrance();
      active.current = false;
      dialog.close();
    };
  }, [open]);
  function current() {
    return active.current && !!modal.current?.open;
  }
  function invalidate() {
    setComparison(undefined);
    setIssue("");
    confirm(false);
  }
  function start() {
    if (open || locked.current) return;
    invalidate();
    setResult(undefined);
    setFrom(String(Math.max(1, target.version - 1)));
    setTo(String(target.version));
    setOpen(true);
  }
  function close() {
    if (locked.current || !current()) return;
    active.current = false;
    modal.current?.close();
    setOpen(false);
    invalidate();
    if (result) restored(result);
    else if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
  }
  async function run(action: "read" | "restore") {
    if (locked.current || !current() || result) return;
    if (action === "restore" && (!ack || !comparison || hasUnsavedChanges())) {
      return setIssue("请先处理当前待稿，并单独确认恢复。");
    }
    locked.current = true;
    const release = action === "restore" ? warnUntilSaved() : undefined;
    setPending(action === "read" ? "正在读取两个版本…" : "正在核对恢复回执…");
    setIssue("");
    confirm(false);
    try {
      if (action === "read") {
        setComparison(undefined);
        const data = await compareVersions(library, target, Number(from), Number(to), current);
        if (current()) setComparison(data);
      } else if (comparison) {
        const receipt = await recoverVersion(comparison, current);
        if (current()) setResult(receipt);
      }
    } catch (error) {
      if (current()) setIssue(error instanceof Error ? error.message : "无法核对，请刷新原工作库。");
    } finally {
      release?.();
      locked.current = false;
      if (current()) setPending("");
    }
  }
  const valid = [from, to].every(v => /^[1-9]\d*$/.test(v) && Number(v) <= target.version);
  function restore(event: MouseEvent<HTMLButtonElement>) {
    if (event.detail < 2) void run("restore");
  }
  return <>
    <button type="button" id="center-history" ref={trigger} aria-haspopup="dialog"
      onClick={event => { if (event.detail < 2) start(); }}>历史</button>
    {open && <dialog ref={modal} id="center-history-dialog" aria-labelledby="center-history-title" data-export-exclude="true"
      className={styles.panel + " " + motion.dialogEnter} onKeyDownCapture={guardKey}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}>
      <div className={styles.top}>
        <h2 id="center-history-title">历史版本 · {result ? "对照基准" : "当前"} v{target.version}</h2>
        <button type="button" id="center-history-close" disabled={!!pending} onClick={close}>关闭</button>
      </div>
      <div className={styles.content}>
        <p>{target.title} · {target.id}</p>
        <div className={styles.controls}>
          <label>预览版本<input type="text" inputMode="numeric" id="center-history-from" value={from}
            disabled={!!pending || !!result} onChange={event => { invalidate(); setFrom(event.currentTarget.value); }} /></label>
          <label>对照版本<input type="text" inputMode="numeric" id="center-history-to" value={to}
            disabled={!!pending || !!result} onChange={event => { invalidate(); setTo(event.currentTarget.value); }} /></label>
          <button id="center-history-preview" type="button" disabled={!valid || !!pending || !!result}
            onClick={event => { if (event.detail < 2) void run("read"); }}>预览对照</button>
        </div>
        {!valid && <p role="alert">请输入 1 至 {target.version} 的整数版本号。</p>}
        {comparison && <VersionDetails comparison={comparison} />}
      </div>
      <div className={styles.bottom}>
        {pending && <p role="status">{pending}</p>}
        {issue && <p id="center-history-issue" role="alert">{issue}</p>}
        {result ? <p id="center-history-result" role="status" data-version={result.version} data-work-id={result.id}>
          已从 v{result.restoredFrom} 恢复为新版本 v{result.version}，保留 v{target.version}。
          {result.head > result.version && "当前最新已为 v" + result.head + "。"}
        </p> : comparison && comparison.from.version < target.version && <div className={styles.controls}>
          <label><input type="checkbox" id="center-history-ack" checked={ack} disabled={!!pending}
            onChange={event => confirm(event.currentTarget.checked)} />
            使用 v{comparison.from.version} 整份内容（含隐藏项），保留 v{target.version}</label>
          <button id="center-history-restore" type="button" disabled={!!pending || !ack}
            onClick={restore}>恢复为 v{target.version + 1}</button>
        </div>}
      </div>
    </dialog>}
  </>;
}
