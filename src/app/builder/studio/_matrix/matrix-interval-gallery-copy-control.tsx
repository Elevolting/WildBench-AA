"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { MatrixDraft } from "../../../../shared/matrix-document";
import type { MatrixIntervalOrigin } from "../../../../shared/charts/matrix-interval-projection";
import { createProtectedIntervalDocument, projectPublicIntervalDocument,
  type ProtectedIntervalDocument } from "../../../../shared/charts/protected-interval-document";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { createProtectedIntervalGalleryCopy } from "./create-matrix-interval-gallery-copy";
import dialogs from "../../editor-dialog.module.css";
import ui from "./matrix-rect-paste-control.module.css";
import styles from "../../builder.module.css";

export function MatrixIntervalGalleryCopyControl({ origin, draft, disabled, matches }: {
  origin: MatrixIntervalOrigin; draft: MatrixDraft; disabled: boolean;
  matches: (origin: MatrixIntervalOrigin) => boolean;
}) {
  const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);
  const incarnation=useRef(0),running=useRef(false),activeMatch=useRef(matches);
  const owner=useRef({library:origin.library,id:origin.id});
  const [capture,setCapture]=useState<{origin:MatrixIntervalOrigin;draft:MatrixDraft}>();
  const [rows,setRows]=useState<string[]>([]),[busy,setBusy]=useState(false);
  const [error,setError]=useState(""),[saved,setSaved]=useState<{id:string;version:number}>();
  useUnsavedWarning(busy || Boolean(capture&&!saved));
  useLayoutEffect(()=>{
    activeMatch.current=matches;
    if(owner.current.library===origin.library&&owner.current.id===origin.id)return;
    owner.current={library:origin.library,id:origin.id};incarnation.current+=1;
    dialog.current?.close();setCapture(undefined);setRows([]);setSaved(undefined);setError("");
  },[matches,origin.library,origin.id]);
  const transfer=capture?.draft.intervalTransfer;
  const rowIds=capture?.draft.rowIds??[];
  let preview:ProtectedIntervalDocument|undefined,invalid="";
  if(capture&&rows.length)try {preview=createProtectedIntervalDocument(capture.draft,capture.origin,rows);}
  catch(issue){invalid=issue instanceof Error ? issue.message : String(issue);}
  const visual=preview?projectPublicIntervalDocument(preview):undefined;
  const ranks=new Map(transfer?.rankRanges.map(row=>[row.rowId,row.text])??[]);
  const locked=busy||Boolean(saved),stale=Boolean(capture&&!matches(capture.origin));
  function open(){
    if(disabled||running.current||!matches(origin)||!draft.intervalTransfer||!draft.rowIds?.length)return;
    incarnation.current+=1;setCapture({origin:{...origin},draft});setRows([]);setSaved(undefined);setError("");
    dialog.current?.showModal();
  }
  function close(){
    if(running.current)return;
    incarnation.current+=1;dialog.current?.close();setCapture(undefined);setRows([]);trigger.current?.focus({preventScroll:true});
  }
  async function confirm(){
    if(!capture||!preview||running.current||saved)return;
    const selection=incarnation.current;
    const stillCurrent=()=>Boolean(dialog.current?.open&&selection===incarnation.current&&activeMatch.current(capture.origin));
    if(!stillCurrent()){setError("原区间版本已变化，请回原作品重新选择。");return;}
    running.current=true;setBusy(true);setError("");
    try{
      const receipt=await createProtectedIntervalGalleryCopy(capture.origin,{rows,expected:preview},stillCurrent);
      if(selection===incarnation.current)setSaved(receipt);
    }catch(issue){if(selection===incarnation.current)setError(issue instanceof Error?issue.message:String(issue));}
    finally{running.current=false;setBusy(false);}
  }
  return <>
    <button type="button" ref={trigger} id="studio-matrix-copy-gallery" className={styles.chipBtn}
      disabled={disabled} onClick={open}>复制到图表库…</button>
    <dialog ref={dialog} className={`${dialogs.panel} ${ui.dialog} ${ui.unitDialog} ${ui.rectangleDialog}`}
      aria-labelledby="matrix-interval-gallery-copy-title" onCancel={event=>{event.preventDefault();close();}}>
      <header><h2 id="matrix-interval-gallery-copy-title">复制为可编辑原生区间图</h2></header>
      <div className={ui.rectangleBody}>
        {capture&&transfer&&<>
          <p>原矩阵：<strong>{capture.draft.spec.title}</strong> · v{capture.origin.version}</p>
          <p>原指标：<strong>{transfer.sourceMeasure.label}</strong> · {transfer.sourceMeasure.unit??"单位未注明"} ·
            {transfer.sourceMeasure.better==="lower"?"越低越好":"越高越好"} ·
            {transfer.sourceMeasure.scale==="log"?"对数轴":"线性轴"} · {transfer.sourceMeasure.reversed?"反向":"正向"}</p>
          <p>明确选择原记录。三数、样本 0/缺测与原名次区间一并保留，原矩阵不变；不重算名次。</p>
          <fieldset className={ui.matrixCopyChoices} disabled={locked||stale}>
            <legend>原始参评行（已选 {rows.length} 项）</legend>
            {rowIds.map((id,i)=>{
              const row=capture.draft.spec.rows[i];
              return row.hidden?null:<label key={id}>
                <input type="checkbox" checked={rows.includes(id)} onChange={event=>{
                  const on=event.target.checked;setError("");setRows(before=>rowIds.filter(key=>key===id?on:before.includes(key)));
                }}/>
                <span>{row.name} · {row.provider} · 当前第 {i+1} 行
                  {row.sourceObservation===undefined?"":` · 来源记录第 ${row.sourceObservation} 条`} · 原名次：{ranks.get(id)}</span>
              </label>;
            })}
          </fieldset>
          {visual&&<div aria-label="所选区间原值">
            <p role="status">复制 {visual.spec.rows.length} 项独立区间记录。</p>
            {visual.spec.rows.map((row,i)=><p key={i}>{row.name} · {row.provider} · {row.low} / {row.value} / {row.high} ·
              样本 {row.samples===null?"—":String(row.samples)} · 原名次 {row.rankRange}</p>)}
          </div>}
          <p>原行绑定仅留在当前工作库，普通图表 JSON、PNG 不附私有标识。</p>
        </>}
        {(error||invalid||stale)&&<p role="alert">{error||invalid||"原区间版本已变化，请重新打开选择。"}</p>}
        {saved&&<p role="status">独立区间图表副本已核实 · v{saved.version}</p>}
      </div>
      <footer className={dialogs.actions}>
        <button type="button" disabled={busy} onClick={close}>{saved?"关闭":"取消复制"}</button>
        {!saved&&<button type="button" className={ui.unitCommit} disabled={!preview||busy||stale}
          onClick={()=>void confirm()}>创建独立图表副本</button>}
        {saved&&capture&&matches(capture.origin)&&<a href={"/builder/charts?open="+encodeURIComponent(saved.id)+"&protected=interval"}>
          打开图库副本</a>}
      </footer>
    </dialog>
  </>;
}
