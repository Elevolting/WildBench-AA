"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { inspectRawMetricCopy, prepareRawMetricCopyConfirmation, previewRawMetricCopy,
  type RawMetricCopyRoster } from "../raw-metric-matrix-browser-model";
import {joinedHeaders} from "../work-session-headers";
import {useUnsavedWarning} from "../use-unsaved-warning";
import {prepareGalleryRawMetricCopy} from "./create-raw-metric-editable-copy";
import {RawMetricSaveUnconfirmed} from "../studio/_matrix/studio-raw-metric-work";
import type { Item } from "../../../shared/work-items";
import styles from "../builder.module.css";
import dialogs from "../editor-dialog.module.css";
import ui from "./library.module.css";

interface Props {
  library?: string;
  item?: Item;
  disabled?: boolean;
  matches?: (source: Item) => boolean;
  prepare?: typeof prepareGalleryRawMetricCopy;
}

function value(n: number | null) { return n === null ? "—（缺测）" : String(n); }
function stateText(state: "plottable" | "zero-total" | "missing") {
  return state === "zero-total" ? "总量为 0，不绘制" : state === "missing" ? "有缺测，不绘制" : "可绘制";
}

export function RawMetricMatrixCopyControl({library,item,disabled=false,matches,prepare=prepareGalleryRawMetricCopy}:Props){
  const [open, setOpen] = useState(false);
  const [roster, setRoster] = useState<RawMetricCopyRoster>();
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [receipt,setReceipt] = useState<{id:string;version:number}>();
  const confirmed=!!receipt;
  const [pendingVerification,setPending]=useState(false);
  const attempt=useRef<Awaited<ReturnType<typeof prepareGalleryRawMetricCopy>>|undefined>(undefined);
  const readOnly=useRef(false);
  useUnsavedWarning(busy||pendingVerification||Boolean(open&&chosen.size&&!receipt));
  const active = useRef(false);
  const alive = useRef(false);
  const restart = useRef(0);
  const marker = item && JSON.stringify([library, item.id, item.version, item.body.document]);
  const latest = useRef({ marker, matches, disabled, library });
  const openedMarker = useRef<string | undefined>(undefined),openedItem=useRef<Item|undefined>(undefined);
  const [opened,setOpened]=useState<{marker:string;item:Item}>();
  const button = useRef<HTMLButtonElement>(null),dialog=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{const element=dialog.current;if(open&&element&&!element.open){element.showModal();return ()=>element.close();}},[open]);
  const uid = useId();
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useLayoutEffect(() => { latest.current = { marker, matches, disabled, library }; },
    [marker, matches, disabled, library]);
  const stale=!!roster&&(!opened||opened.marker!==marker||matches?.(opened.item)===false);
  const analysis = useMemo(() => {
    try { return { preview: roster ? previewRawMetricCopy(roster, [...chosen]) : null, issue: "" }; }
    catch (e) { return { preview: null, issue: e instanceof Error ? e.message : String(e) }; }
  }, [chosen, roster]);
  const preview = analysis.preview;
  const whole = useMemo(() => {
    try { return roster?.spec.kind === "ternary" ? previewRawMetricCopy(roster, roster.visible) : null; }
    catch { return null; } // No derived tag for an original row that failed the strict numeric check.
  }, [roster]);
  const composition = new Map(whole?.computed.kind === "ternary" ? whole.computed.rows.map(r => [r.rowId, r.status]) : []);

  function start() {
    if(active.current)return;
    if(pendingVerification&&attempt.current&&roster){if(library===roster.library)setOpen(true);return;}
    if (!library || !item || disabled || matches?.(item) === false) return;
    restart.current++; openedMarker.current = marker;openedItem.current=item;if(marker)setOpened({marker,item});
    setChosen(new Set());setReceipt(undefined);setPending(false);attempt.current=undefined;setIssue("");setRoster(undefined);setOpen(true);
    try { setRoster(inspectRawMetricCopy(library, item)); }
    catch (error) { setIssue(error instanceof Error ? error.message : String(error)); }
  }
  function close() {
    if(active.current)return;
    if(pendingVerification){setOpen(false);button.current?.focus({preventScroll:true});return;}
    restart.current++; openedMarker.current = undefined;openedItem.current=undefined;setOpened(undefined);
    setOpen(false);setRoster(undefined);setChosen(new Set());setIssue("");attempt.current=undefined;
    button.current?.focus({ preventScroll: true });
  }
  function select(index: number, enabled: boolean) {
    setIssue("");
    setChosen(earlier => { const next = new Set(earlier); if (enabled) next.add(index); else next.delete(index); return next; });
  }
  async function confirm(verifyOnly=false) {
    if(!roster||active.current||confirmed||(!verifyOnly&&(!preview||disabled||stale||pendingVerification))||
       (verifyOnly&&!attempt.current))return;
    const ticket=restart.current;
    readOnly.current=verifyOnly;
    const current=()=>alive.current&&ticket===restart.current&&latest.current.library===roster.library&&
      joinedHeaders()["X-WildBench-Library"]===roster.library&&(readOnly.current||
        (latest.current.marker===openedMarker.current&&!latest.current.disabled&&!!openedItem.current&&latest.current.matches?.(openedItem.current)!==false));
    if(!current()){readOnly.current=false;setIssue("原工作库或版本已变化。");return;}
    active.current=true;setBusy(true);setIssue("");
    let task=attempt.current;
    try{
      if(!verifyOnly){
        if(!preview)return;
        const prepared=await prepareRawMetricCopyConfirmation(roster,preview.indices);
        if(!current())return;
        task=await prepare(prepared,current);attempt.current=task;
      }
      if(!task||!current())return;
      const result=await (verifyOnly?task.verify():task.commit());
      if(current()){setReceipt(result);setPending(false);attempt.current=undefined;}
    }catch(error){
      if(alive.current&&ticket===restart.current){
        setIssue(error instanceof Error?error.message:String(error));
        if(task&&(verifyOnly||error instanceof RawMetricSaveUnconfirmed))setPending(true);
        else attempt.current=undefined;
      }
    }finally{readOnly.current=false;active.current=false;if(alive.current&&ticket===restart.current)setBusy(false);}
  }

  if (!item || !library) return null;
  return <>
    <button id="library-editable-copy" ref={button} type="button" className={styles.iconBtn} disabled={open||(!pendingVerification&&disabled)||(pendingVerification&&library!==roster?.library)} onClick={start}>
      {pendingVerification?"核对未确认的原值副本…":"核对可编辑原值…"}
    </button>
    {open && <dialog ref={dialog} aria-labelledby={uid + "-title"} className={`${dialogs.panel} ${styles.formControls} ${ui.editableCopyDialog}`} data-export-exclude="true" onCancel={event=>{event.preventDefault();close();}}>
      <h3 id={uid + "-title"}>确认原始行与列</h3>
      {roster && <>
        <p style={{ overflowWrap: "anywhere" }}>「{roster.spec.title}」 · v{roster.item.version} ·
          完整显示 {roster.visible.length} 条当前可见记录；另有 {roster.excluded} 条隐藏或未纳入原图，不可勾选。</p>
        <p>{roster.spec.kind === "rank-correlation" ? "秩、相关系数及共同样本数为只读计算。不够三项或无变异不显示系数。" :
          "只复制三个原组成量，份额为只读计算。总量为 0 或含缺测保留原记录，但不绘制。"}</p>
        <ul aria-label="全部原始指标列">{roster.spec.measures.map(axis => <li key={axis.label} style={{ overflowWrap: "anywhere" }}>
          {axis.label} · {axis.unit ?? "单位未登记"}{axis.componentOf ? " · 所属总量：" + axis.componentOf : ""} ·
          {axis.better === "lower" ? "越低越好" : "越高越好"}
        </li>)}</ul>
        <fieldset disabled={busy || disabled || stale || confirmed || pendingVerification} className={ui.editableCopyRoster} style={{ minWidth: 0 }}>
          <legend>明确勾选原始记录</legend>
          <button type="button" className={styles.chipBtn} disabled={!roster.visible.length}
            onClick={() => setChosen(new Set(roster.visible))}>全选当前可见</button>
          <button type="button" className={styles.chipBtn} disabled={!chosen.size} onClick={() => setChosen(new Set())}>清空</button>
          <p>已选 {chosen.size} 条；0 为原值，— 为缺测。</p>
          {roster.visible.map(i => {
            const row = roster.spec.rows[i];
            const coverage = composition.get("observed-" + i);
            return <div key={i} style={{ overflowWrap: "anywhere" }}>
              <label><input type="checkbox" checked={chosen.has(i)} onChange={event => select(i, event.currentTarget.checked)} />
                原记录第 {i + 1} 条 · {row.name} · {row.provider} · {row.group}</label>
              <p style={{ overflowWrap: "anywhere" }}>{row.values.map((n, c) => roster.spec.measures[c].label + " " + value(n)).join("；")}
                {coverage ? " · " + stateText(coverage) : ""}</p>
            </div>;
          })}
        </fieldset>
        {preview?.computed.kind === "rank-correlation" && <ul aria-label="派生共同样本（只读）">
          {preview.computed.pairs.map(pair => {
            const name = (id: string) => roster.spec.measures[Number(id.slice("source-column-".length))].label;
            return <li key={pair.leftId + pair.rightId}>{name(pair.leftId)} / {name(pair.rightId)}：共同 {pair.commonCount} / {pair.visibleCount}；
              {pair.reason === "insufficient" ? "不足 3 项，不能计算" : pair.reason === "constant" ? "指标无变异，不能计算" : "可计算"}
            </li>;
          })}
        </ul>}
        {preview?.computed.kind === "ternary" && <p>选中可绘制 {preview.computed.rows.filter(row => row.status === "plottable").length} 条；
          零总量 {preview.computed.rows.filter(row => row.status === "zero-total").length} 条；缺测 {preview.computed.rows.filter(row => row.status === "missing").length} 条。</p>}
      </>}
      {stale && <p role="alert">原工作库或图表版本已变化，请重新打开。</p>}
      {pendingVerification && <p role="status">只核对已提交的同一操作，不另发。</p>}
      {!!analysis.issue && <p role="alert">{analysis.issue}</p>}
      {!!issue && <p role="alert">{issue}</p>}
      {receipt && <p role="status">已核对独立副本 · v{receipt.version}</p>}
      <div className={dialogs.actions}>
        <button type="button" className={styles.chipBtn} onClick={close} disabled={busy}>{pendingVerification?"暂不核对":confirmed ? "关闭" : "取消"}</button>
        {!confirmed && <button type="button" className={styles.presetApplyBtn} disabled={busy || disabled || stale || !preview || pendingVerification}
          onClick={() => void confirm()}>{busy ? "正在核对…" : "确认所选原值"}</button>}
        {pendingVerification&&<button type="button" className={styles.presetApplyBtn} disabled={busy} onClick={()=>void confirm(true)}>只读核对本次创建</button>}
        {receipt&&<a className={styles.presetApplyBtn} href={"/builder/studio?open="+encodeURIComponent(receipt.id)+"&protected=raw-metric"}>到 Studio 编辑副本</a>}
      </div>
    </dialog>}
  </>;
}
