"use client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { participantNameFor } from "../../../../shared/participant-display";
import type { RankingDataset } from "../../../../shared/ranking";
import { guardPointerContinuation } from "../../board-action";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import dialogs from "../../editor-dialog.module.css";
import ui from "../_matrix/matrix-rect-paste-control.module.css";
import { previewRankingFill, type RankingRectangle } from "./studio-ranking-rectangle";

type Origin = RankingRectangle["origin"];
type Props = {
  dataset: RankingDataset;
  origin: Origin;
  initialTarget?: string;
  work: { id: string; version: number };
  close: () => void;
  commit: (step: RankingRectangle) => Promise<void>;
};

export function RankingFillHandle({ origin, begin, identity }: {
  identity: string;
  origin: Origin; begin: (origin: Origin, through?: string) => void;
}) {
  const start = useRef<{ x: number; y: number; pointer: number } | undefined>(undefined);
  const swallow = useRef(false);
  return <button type="button" className={`${ui.fillHandle} ${ui.rankFillHandle}`} data-ranking-fill-handle=""
    id="studio-ranking-fill-handle" aria-haspopup="dialog" aria-label={`从当前排榜数值格向下填充 · ${identity}`} title="拖到同列下方，或点击选择终点"
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      swallow.current=false;
      start.current={x:event.clientX,y:event.clientY,pointer:event.pointerId};
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerCancel={() => { start.current=undefined;swallow.current=false; }}
    onPointerUp={event => {
      const first=start.current;start.current=undefined;
      if (!first || first.pointer!==event.pointerId || Math.hypot(event.clientX-first.x,event.clientY-first.y)<6) return;
      swallow.current=true;
      const cell=event.currentTarget.ownerDocument.elementFromPoint(event.clientX,event.clientY)
        ?.closest<HTMLElement>("[data-rectangle-row][data-rectangle-field]");
      if (cell?.dataset.rectangleField===origin.field && cell.dataset.rectangleRow && cell.dataset.rectangleRow!==origin.rowId) {
        const through=cell.dataset.rectangleRow;
        // Open after the release gesture has been delivered. Otherwise a
        // generated touch click can be retargeted at the new modal's footer.
        event.currentTarget.ownerDocument.defaultView?.requestAnimationFrame(()=>begin(origin,through));
      }
    }}
    onKeyDown={event => { if (event.key === "Enter" || event.key === " ") swallow.current=false; }}
    onClick={event => {
      // Touch may emit a click with detail=0 after a completed drag. Any
      // new intentional pointerdown or keyboard activation clears this latch.
      if (swallow.current) { swallow.current=false;event.preventDefault();event.stopPropagation();return; }
      begin(origin);
    }}>填充</button>;
}

export function StudioRankingFill({ dataset, origin, initialTarget, work, close, commit }: Props) {
  const dialog = useRef<HTMLDialogElement>(null), writing=useRef(false);
  const cancelTouch=useRef<{id:number; x:number; y:number} | undefined>(undefined);
  const [through,setThrough]=useState(initialTarget ?? "");
  const [mode,setMode]=useState<"copy"|"increment">("copy");
  const [busy,setBusy]=useState(false),[failure,setFailure]=useState("");
  const at=dataset.models.findIndex(row=>row.rowId===origin.rowId);
  const row=dataset.models[at];
  const name = participantNameFor(dataset.models);
  const [submitted,setSubmitted]=useState(false);
  const preview=useMemo(()=>{
    if (!through) return {};
    try { return { plan:previewRankingFill(dataset,origin,through,mode) }; }
    catch (error) { return { error:error instanceof Error?error.message:String(error) }; }
  },[dataset,origin,through,mode]);
  const {plan}=preview;
  const issues=plan?.cells.filter(cell=>cell.issue)??[];
  useUnsavedWarning(Boolean(through)||busy);
  useLayoutEffect(()=>{const elem=dialog.current;elem?.showModal();return()=>elem?.close();},[]);
  function dismiss() { dialog.current?.close();close(); }
  async function apply(){
    if (!plan || issues.length || writing.current)return;
    writing.current=true;setBusy(true);setSubmitted(true);setFailure("");
    try{await commit(plan);dismiss();}
    catch(error){setFailure(error instanceof Error?error.message:String(error));}
    finally{writing.current=false;setBusy(false);}
  }
  return <dialog id="studio-ranking-fill-dialog" ref={dialog} className={`${dialogs.panel} ${ui.dialog} ${ui.unitDialog} ${ui.rectangleDialog}`} aria-labelledby="rank-fill-heading"
    onCancel={event=>{event.preventDefault();if(!writing.current)dismiss();}}>
    <header><h2 id="rank-fill-heading">预览单榜向下填充</h2></header>
    <div className={ui.rectangleBody}>
      <p>目标作品：<strong>{dataset.title}</strong> · {work.id.slice(-8)} · v{work.version}</p>
      <p>起点：第 {at+1} 行 · {row && name(row)} · {origin.field==="score"?"分数":dataset.costLabel||"副轴"}</p>
      <label>填充方式 <select id="studio-ranking-fill-mode" value={mode} disabled={busy||submitted} onChange={e=>setMode(e.target.value==="increment"?"increment":"copy")}>
        <option value="copy">复制起点值</option>
        <option value="increment" disabled={at<1}>按前一格与起点差值递增</option>
      </select></label>
      <label>填充到 <select id="studio-ranking-fill-through" value={through} disabled={busy||submitted} onChange={e=>setThrough(e.target.value)}>
        <option value="">请选择同列下方终点</option>
        {dataset.models.slice(at+1).map((item,i)=><option key={item.rowId} value={item.rowId}>第 {at+i+2} 行 · {name(item)} · {item.provider}{item.hidden?"（隐藏）":""}</option>)}
      </select></label>
      {plan&&<>
        <p role="status">{plan.cells.length} 格 · {plan.cells.filter(cell=>cell.hidden).length} 格属于隐藏行</p>
        <ul aria-label="填充值对照">{plan.cells.slice(0,20).map(cell=><li key={cell.rowId}>
          第 {cell.row} 行 · {name(dataset.models[cell.row - 1])}{cell.hidden?"（隐藏）":""}：{cell.before??"缺测"} → {cell.issue ? "不可写" : cell.value??"缺测"}
        </li>)}</ul>
        {plan.cells.length>20&&<p>只列前 20 项。已选终点和所有目标格在确认前一并核对。</p>}
      </>}
      {(failure||preview.error||issues[0]?.issue)&&<p role="alert">{failure||preview.error||issues[0]?.issue}</p>}
    </div>
    <footer className={dialogs.actions}>
      <button type="button" id="studio-ranking-fill-cancel" disabled={busy} onClick={dismiss}
        onPointerDown={event=>{
          if (event.isPrimary && event.pointerType==="touch" && event.button===0) cancelTouch.current={id:event.pointerId,x:event.clientX,y:event.clientY};
        }}
        onPointerCancel={()=>{cancelTouch.current=undefined;}}
        onPointerUp={event=>{
          const started=cancelTouch.current;cancelTouch.current=undefined;
          if (!started || event.pointerId!==started.id || Math.hypot(event.clientX-started.x,event.clientY-started.y)>10 ||
            !event.currentTarget.contains(event.currentTarget.ownerDocument.elementFromPoint(event.clientX,event.clientY))) return;
          // A short tap immediately after touch drag can deliver pointerup
          // without a click. Cancel is non-writing and never retargets it.
          event.preventDefault();
          guardPointerContinuation(event.nativeEvent,event.currentTarget.ownerDocument.defaultView);
          dismiss();
        }}>取消填充</button>
      <button type="button" id="studio-ranking-fill-apply" className={ui.unitCommit} disabled={busy||!plan||Boolean(issues.length)} onClick={()=>void apply()}>确认填充</button>
    </footer>
  </dialog>;
}
