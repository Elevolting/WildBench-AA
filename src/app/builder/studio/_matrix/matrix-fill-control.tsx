"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fillShortcut } from "../entrant-navigation";
import { matrixRowLabels } from "../../matrix-row-labels";
import type { MatrixDraft } from "../../../../shared/matrix-document";
import {planMatrixFill, verifiedFillChanges, type MatrixFillPlan} from "../../../../shared/matrix-fill-plan";
import {useUnsavedWarning} from "../../use-unsaved-warning";
import ui from "./matrix-rect-paste-control.module.css";

type Origin={rowId:string;columnId:string};
type Scope={library?:string;work?:string|null;version?:number};
type FillAccess={cursor?:Origin;allowed:boolean;begin:(origin:Origin,target?:Origin)=>void};
const FillContext=createContext<FillAccess|null>(null);

function locate(node: EventTarget|null): Origin | undefined {
  if (!(node instanceof HTMLElement)) return undefined;
  const tag=node.closest<HTMLElement>("[data-paste-row][data-paste-column]");
  const rowId=tag?.dataset.pasteRow,columnId=tag?.dataset.pasteColumn;
  return rowId&&columnId?{rowId,columnId}:undefined;
}

export function MatrixFillHandle({rowId,columnId,label}:{rowId?:string;columnId?:string;label:string}) {
  const api=useContext(FillContext);
  const start=useRef<{x:number;y:number;pointer:number}>(null);
  const suppress=useRef(false);
  if(!rowId||!columnId||!api?.allowed||api.cursor?.rowId!==rowId||api.cursor.columnId!==columnId) return null;
  const origin={rowId,columnId};
  return <button type="button" id="studio-matrix-fill-handle" aria-haspopup="dialog" className={ui.fillHandle} aria-label={`从当前格向下填充 · ${label}`} title="拖到下方目标格，或点击选择范围"
    onPointerDown={ev=>{
      if(!ev.isPrimary||ev.button!==0) return;
      suppress.current=false;start.current={x:ev.clientX,y:ev.clientY,pointer:ev.pointerId};
      ev.currentTarget.setPointerCapture(ev.pointerId);
    }}
    onPointerCancel={()=>{start.current=null;suppress.current=false;}}
    onPointerUp={ev=>{
      const first=start.current;start.current=null;
      if(!first||first.pointer!==ev.pointerId||Math.hypot(ev.clientX-first.x,ev.clientY-first.y)<6) return;
      suppress.current=true;
      const target=locate(ev.currentTarget.ownerDocument.elementFromPoint(ev.clientX,ev.clientY));
      if(target&&target.columnId===columnId&&target.rowId!==rowId) api.begin(origin,target);
    }}
    onClick={ev=>{
      if(suppress.current&&ev.detail>0){suppress.current=false;return;}
      api.begin(origin);
    }}>填</button>;
}

export function MatrixFillControl({draft,scope,disabled,commit,children}:{
  draft: MatrixDraft; scope:Scope; disabled:boolean;
  commit:(next:MatrixDraft,expected:Scope)=>Promise<boolean>; children:ReactNode;
}) {
  const [cursor,setCursor]=useState<Origin>();
  const [selection,setSelection]=useState<{origin:Origin;through:string; scope:Scope}>();
  const [mode,setMode]=useState<"copy"|"increment">("copy");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const dialog=useRef<HTMLDialogElement>(null), writing=useRef(false);
  const focus=useRef<HTMLElement|null>(null);
  const allowed=Boolean(scope.library&&scope.work&&scope.version&&!disabled&&draft.rowIds&&draft.columnIds);
  useUnsavedWarning(Boolean(selection)||busy);
  const rowIds=draft.rowIds??[], columnIds=draft.columnIds??[];
  const stale=Boolean(selection&&(scope.library!==selection.scope.library||scope.work!==selection.scope.work||scope.version!==selection.scope.version));
  const sourceIndex=selection?rowIds.indexOf(selection.origin.rowId):-1;
  const colIndex=selection?columnIds.indexOf(selection.origin.columnId):-1;
  const measure=draft.spec.measures[colIndex];
  const band=rowIds.map((row,index)=>({row,value:draft.spec.rows[index].values[colIndex]??null}));
  let plan:MatrixFillPlan|undefined, previewError="";
  if(selection?.through&&!stale&&measure&&sourceIndex>=0){
    try {
      const source=mode==="copy"?[rowIds[sourceIndex]]:[rowIds[sourceIndex-1],rowIds[sourceIndex]];
      plan=planMatrixFill({...measure,column:selection.origin.columnId},band,source,selection.through,mode);
    } catch(issue){previewError=issue instanceof Error?issue.message:String(issue);}
  }
  useLayoutEffect(() => {
    if (selection && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [selection]);
  function begin(origin:Origin,target?:Origin){
    if(!allowed||writing.current||!dialog.current||dialog.current.open)return;
    const start=rowIds.indexOf(origin.rowId), end=target?rowIds.indexOf(target.rowId):-1;
    if(target&&(target.columnId!==origin.columnId||end<=start)){setNotice("只能在同一列向下填充。");return;}
    focus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    setSelection({origin,through:target?.rowId??"",scope});setMode("copy");setNotice("");setError("");
  }
  function close(){
    if(writing.current)return;
    dialog.current?.close();setSelection(undefined);setError("");
    focus.current?.focus({preventScroll:true});
  }
  async function apply(){
    if(!allowed||writing.current||!selection||!plan||stale||!measure)return;
    writing.current=true;setBusy(true);setError("");let success=false;
    try{
      const changes=verifiedFillChanges(plan,{...measure,column:selection.origin.columnId},band);
      if(!changes.length){success=true;setNotice("数值没有变化，没有写入。");return;}
      const edits=new Map(changes.map(item=>[item.row,item.value]));
      const spec={...draft.spec,rows:draft.spec.rows.map((row,index)=>{
        const id=rowIds[index];if(!edits.has(id))return row;
        const values=[...row.values];values[colIndex]=edits.get(id)??null;
        return {...row,values};
      })};
      const publicMeasurements=draft.publicMeasurements?.map(item=>
        item.columnId===selection.origin.columnId&&edits.has(item.rowId)?{...item,handEdited:true}:item);
      const next={...draft,spec,...(publicMeasurements?{publicMeasurements}:{})};
      if(await commit(next,selection.scope)){
        success=true;setNotice(`已填充 ${changes.length} 格，可整次撤销。原来源未被复制。`);
      }else setError("保存未确认，原预览保留。请核对工作版本。");
    }catch(issue){setError(issue instanceof Error?issue.message:String(issue));}
    finally {writing.current=false;setBusy(false);if(success)close();}
  }
  const remember=(target:EventTarget|null)=>{const origin=locate(target);if(origin)setCursor(origin);};
  const labels = selection ? matrixRowLabels(draft.spec.rows) : [];
  const name = (id: string) => {
    const i = rowIds.indexOf(id);
    if (stale || i < 0) return "原行已变化";
    return labels[i] + (draft.spec.rows[i]?.hidden ? "（已隐藏）" : "");
  };
  return <FillContext.Provider value={{cursor,allowed,begin}}>
    <section onFocusCapture={event=>remember(event.target)} onPointerDownCapture={event=>remember(event.target)}
      onKeyDownCapture={event => {
        if (!(event.target instanceof HTMLInputElement)) return;
        const origin = locate(event.target);
        if (!origin) return;
        fillShortcut(event, () => {
          if (allowed) begin(origin);
          else setNotice("请先提交当前输入并确认保存，再向下填充。");
        });
      }}>
      <button type="button" id="studio-matrix-fill" aria-haspopup="dialog" className={ui.fillTrigger} disabled={!allowed||!cursor} onClick={()=>{if(cursor)begin(cursor);}}>向下填充…</button>
      {notice&&<p role="status">{notice}</p>}
      {children}
      <dialog id="studio-matrix-fill-dialog" ref={dialog} className={`${ui.dialog} ${ui.unitDialog} ${ui.rectangleDialog} ${ui.fillDialog}`} aria-labelledby="studio-matrix-fill-title"
        onCancel={ev=>{ev.preventDefault();close();}}>
        <header><h2 id="studio-matrix-fill-title">预览向下填充</h2></header>
        <div className={ui.rectangleBody}>
          {selection&&<>
            <p>起点：第 {sourceIndex+1} 行 · {name(selection.origin.rowId)} · {measure?.label}{measure?.unit?`（${measure.unit}）`:""}</p>
            <label>填充方式 <select id="studio-matrix-fill-mode" value={mode} disabled={busy||stale} onChange={e=>setMode(e.target.value==="increment"?"increment":"copy")}>
              <option value="copy">复制起点值</option><option value="increment" disabled={sourceIndex<1}>按上方一格与起点的差值递增</option>
            </select></label>
            <label>填充到 <select id="studio-matrix-fill-through" value={selection.through} disabled={busy||stale}
              onChange={e=>setSelection(prev=>prev?{...prev,through:e.target.value}:prev)}>
              <option value="">请选择终点</option>
              {rowIds.slice(sourceIndex+1).map((id,i)=><option key={id} value={id}>第 {sourceIndex+i+2} 行 · {name(id)}</option>)}
            </select></label>
            {plan&&<ul aria-label="填充值对照">{plan.destinations.map(cell=><li key={cell.row}>
              第 {rowIds.indexOf(cell.row)+1} 行 · {name(cell.row)}：
              {cell.value??"缺测"} → {cell.next??"缺测"}
            </li>)}</ul>}
            {stale&&<p role="alert">作品版本已变化，本次不会写入。请关闭后重新预览。</p>}
            {(error||previewError)&&<p role="alert">{error||previewError}</p>}
          </>}
        </div>
        <footer className={ui.actions}>
          <button type="button" id="studio-matrix-fill-cancel" disabled={busy} onClick={close}>取消填充</button>
          {selection&&<button type="button" id="studio-matrix-fill-apply" className={ui.unitCommit} disabled={busy||stale||!plan} onClick={()=>void apply()}>确认填充</button>}
        </footer>
      </dialog>
    </section>
  </FillContext.Provider>;
}
