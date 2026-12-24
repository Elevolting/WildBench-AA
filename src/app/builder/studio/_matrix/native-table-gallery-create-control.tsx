"use client";

import {useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from "react";
import {readMatrixFile} from "../../../../shared/matrix-document";
import {joinedHeaders} from "../../work-session-headers";
import {useUnsavedWarning} from "../../use-unsaved-warning";
import styles from "../../builder.module.css";
import dialogs from "../../editor-dialog.module.css";
import ui from "./matrix-rect-paste-control.module.css";
import type {MatrixGalleryOrigin} from "./create-matrix-gallery-copy";
import {captureNativeTableSource,NativeTableCreateUnconfirmed,NativeTableTargetMoved,prepareNativeTableGalleryCreate,
  type FrozenNativeTableSource} from "./create-native-table-gallery-target";
import {proposeNativeTableGalleryTarget,type NewNativeTableKind,type NewNativeTableRequest} from "./propose-native-table-gallery-target";

const names:Record<NewNativeTableKind,string>={category:"分类排名（单原值列）",share:"百分比堆叠（已登记组成）",
  radar:"原值共同轴雷达（不使用 Studio 归一）",heatmap:"归一化热力图（重新计算色阶）",matrix:"能力排名连线（重新排名）"};
const failure=(error:unknown)=>error instanceof Error?error.message:String(error);
type Attempt=Awaited<ReturnType<typeof prepareNativeTableGalleryCreate>>;

export function NativeTableGalleryCreateControl({origin,disabled,matches,prepare=prepareNativeTableGalleryCreate,
  capture=captureNativeTableSource}:{
  origin:MatrixGalleryOrigin;disabled:boolean;matches:(origin:MatrixGalleryOrigin)=>boolean;
  prepare?:typeof prepareNativeTableGalleryCreate;capture?:typeof captureNativeTableSource;
}){
  const title=useId(),dialog=useRef<HTMLDialogElement>(null),button=useRef<HTMLButtonElement>(null);
  const scope=useRef({origin,disabled,matches}),serial=useRef(0),running=useRef(false),mounted=useRef(false),readOnly=useRef(false);
  const attempt=useRef<Attempt|undefined>(undefined);
  const [source,setSource]=useState<FrozenNativeTableSource>(),[kind,setKind]=useState<NewNativeTableKind>("category");
  const [columns,setColumns]=useState<string[]>([]),[rows,setRows]=useState<string[]>([]);
  const [radar,setRadar]=useState(false),[confirmed,setConfirmed]=useState(false),[acceptedSources,setAcceptedSources]=useState(false);
  const [holding,setHolding]=useState(false),[busy,setBusy]=useState(false),[issue,setIssue]=useState("");
  const [result,setResult]=useState<{id:string;version:1;omittedCellSources:number}>();
  useUnsavedWarning(busy||holding||Boolean(source&&confirmed&&!result));
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useLayoutEffect(()=>{scope.current={origin,disabled,matches};},[origin,disabled,matches]);

  const draft=useMemo(()=>source?readMatrixFile(source.raw):undefined,[source]);
  // Render from props/state only; matches() consults the live draft refs in event handlers.
  const stale=Boolean(source&&(origin.id!==source.id||origin.library!==source.library||origin.version!==source.version));
  const request:NewNativeTableRequest|undefined=kind==="radar"
    ?radar?{kind,rows,columns,confirmedScale:"original-common-axis"}:undefined:{kind,rows,columns};
  let preview:ReturnType<typeof proposeNativeTableGalleryTarget>|undefined,invalid="";
  if(draft&&request&&columns.length&&rows.length)try{preview=proposeNativeTableGalleryTarget(draft,request);}
  catch(error){invalid=failure(error);}

  function current(ticket:number,frozen:MatrixGalleryOrigin){
    const live=scope.current;
    return mounted.current&&rootScope(ticket,frozen)&&
      (readOnly.current||(!live.disabled&&live.origin.id===frozen.id&&live.origin.version===frozen.version&&live.matches(frozen)));
  }
  function rootScope(ticket:number,source:MatrixGalleryOrigin){
    return serial.current===ticket&&scope.current.origin.library===source.library&&joinedHeaders()["X-WildBench-Library"]===source.library;
  }
  function resetConsent(){setConfirmed(false);setAcceptedSources(false);setIssue("");}
  function release(){attempt.current=undefined;setHolding(false);}
  async function open(){
    if(running.current||dialog.current?.open)return;
    if(holding&&attempt.current&&source){
      if(scope.current.origin.library===source.library)dialog.current?.showModal();
      return;
    }
    if(disabled||!matches(origin))return;
    serial.current++;
    const ticket=serial.current,original={...origin};
    release();setResult(undefined);setSource(undefined);setKind("category");setRows([]);setColumns([]);
    setRadar(false);resetConsent();dialog.current?.showModal();
    running.current=true;setBusy(true);
    try{
      const frozen=await capture(original,()=>current(ticket,original));
      if(current(ticket,original))setSource(frozen);
    }catch(error){if(mounted.current&&serial.current===ticket)setIssue(failure(error));}
    finally{running.current=false;if(mounted.current&&serial.current===ticket)setBusy(false);}
  }
  function close(){
    if(running.current)return;
    dialog.current?.close();button.current?.focus({preventScroll:true});
    if(holding)return;
    serial.current++;
    release();setSource(undefined);resetConsent();
  }
  function toggle(set:typeof setColumns,id:string,on:boolean){
    resetConsent();set(old=>on?old.includes(id)?old:[...old,id]:old.filter(value=>value!==id));
  }
  async function confirm(onlyVerify=false){
    if(!source||result||running.current||(onlyVerify?!attempt.current:
      !request||!preview||!confirmed||stale||holding||(preview.omittedCellSources>0&&!acceptedSources)))return;
    const ticket=serial.current, frozen=source;
    readOnly.current=onlyVerify;
    if(!current(ticket,frozen)){readOnly.current=false;setIssue("原库或原矩阵已切换。");return;}
    let task=attempt.current;
    running.current=true;setBusy(true);setIssue("");
    try{
      if(!onlyVerify&&request&&preview){
        task=await prepare({source:frozen,request,expectedDocument:preview.document,omittedCellSources:preview.omittedCellSources,
          acceptedNewChart:confirmed,acceptedCellSourceOmission:acceptedSources},()=>current(ticket,frozen));
        attempt.current=task;
      }
      if(!task||!current(ticket,frozen))return;
      const receipt=await (onlyVerify?task.verify():task.commit());
      if(current(ticket,frozen)){setResult(receipt);release();}
      else if(mounted.current&&serial.current===ticket){setHolding(true);setIssue("原页面已切换；保留本次操作，只核对回执。");}
    }catch(error){
      if(mounted.current&&serial.current===ticket){
        setIssue(failure(error));
        if(task&&!(error instanceof NativeTableTargetMoved)&&(onlyVerify||error instanceof NativeTableCreateUnconfirmed))setHolding(true);
        else release();
      }
    }finally{
      readOnly.current=false;running.current=false;
      if(mounted.current&&serial.current===ticket)setBusy(false);
    }
  }

  const locked=busy||Boolean(result)||holding||stale||disabled;
  return <>
    <button id="studio-native-table-new-chart" className={styles.chipBtn} type="button" ref={button}
      disabled={holding?origin.library!==source?.library:disabled} onClick={()=>void open()}>
      {holding?"核对上次新图…":"按原值新建图库图…"}
    </button>
    <dialog ref={dialog} className={dialogs.panel+" "+ui.dialog+" "+ui.unitDialog+" "+ui.rectangleDialog}
      aria-labelledby={title} onCancel={event=>{event.preventDefault();close();}}>
      <header><h2 id={title}>按原值新建独立图表</h2></header>
      <div className={ui.rectangleBody}>
        {source&&draft&&<>
          <p>原矩阵：<strong>{draft.spec.title}</strong> · v{source.version}。选原始行列重算一张新图，不恢复任何原图或原样式。</p>
          <p>整体原出处：{draft.spec.source}。原作者文字、单位、方向、0 与缺测随所选原值保留；不带权重、配色或原图谱系。</p>
          <label>新图图型 <select value={kind} disabled={locked} onChange={event=>{
            const value=event.currentTarget.value;
            if(!Object.hasOwn(names,value))return;
            setKind(value as NewNativeTableKind);setColumns([]);setRadar(false);resetConsent();
          }}>{Object.entries(names).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
          {kind==="radar"&&<label><input type="checkbox" checked={radar} disabled={locked} onChange={event=>{
            setRadar(event.currentTarget.checked);resetConsent();}}/>明确使用图库原值共同轴；不还原 Studio 的逐列归一和优劣方向换算</label>}
          <fieldset className={ui.matrixCopyChoices} disabled={locked}><legend>明确选择原值列（已选 {columns.length} 列）</legend>
            {draft.columnIds?.map((id,i)=>{
              const axis=draft.spec.measures[i];
              return <label key={id} style={{overflowWrap:"anywhere"}}><input type={kind==="category"?"radio":"checkbox"}
                name={kind==="category"?title+"-measure":undefined} checked={columns.includes(id)} onChange={event=>{
                  if(kind==="category"){setColumns([id]);resetConsent();}
                  else toggle(setColumns,id,event.currentTarget.checked);
                }}/>{axis.label} · {axis.unit??"单位未登记"} · {axis.better==="lower"?"越低越好":"越高越好"}
                {axis.scale==="log"?" · 对数":""}{axis.reversed?" · 反轴":""}</label>;
            })}
          </fieldset>
          <fieldset className={ui.matrixCopyChoices} disabled={locked}><legend>明确选择原记录（已选 {rows.length} 条）</legend>
            <button type="button" className={styles.chipBtn} onClick={()=>{
              setRows(draft.rowIds?.filter((_,i)=>!draft.spec.rows[i].hidden&&(draft.spec.selection===undefined||draft.spec.selection.includes(i)))??[]);resetConsent();
            }}>选全部可见原记录</button>
            <button type="button" className={styles.chipBtn} disabled={locked||rows.length===0} onClick={()=>{setRows([]);resetConsent();}}>清空所选行</button>
            {draft.rowIds?.map((id,i)=>{
              const row=draft.spec.rows[i];
              return row.hidden||(draft.spec.selection!==undefined&&!draft.spec.selection.includes(i))?null:
                <label key={id} style={{overflowWrap:"anywhere"}}><input type="checkbox" checked={rows.includes(id)}
                  onChange={event=>toggle(setRows,id,event.currentTarget.checked)}/>
                  第 {i+1} 条 · {row.name} · {row.provider} · {row.group}{row.sourceObservation===undefined?"":" · 来源记录 "+row.sourceObservation}</label>;
            })}
          </fieldset>
          {preview&&<>
            <p role="status">新建 {names[preview.kind]}：{preview.spec.rows.length} 条、{preview.spec.measures.length} 列。</p>
            <p>{preview.notice}</p>
            {preview.omittedCellSources>0&&<p>所选格有 {preview.omittedCellSources} 条逐格出处，普通新图不承载，仍保留于原矩阵。</p>}
            <label><input type="checkbox" checked={confirmed} disabled={locked}
              onChange={event=>setConfirmed(event.currentTarget.checked)}/>确认按 v{source.version} 的已选原值新建独立图</label>
            {preview.omittedCellSources>0&&<label><input type="checkbox" checked={acceptedSources} disabled={locked}
              onChange={event=>setAcceptedSources(event.currentTarget.checked)}/>知悉逐格出处只留原矩阵</label>}
          </>}
        </>}
        {stale&&!holding&&<p role="alert">原矩阵版本已变化，请关闭后重新核对。</p>}
        {(issue||invalid)&&<p role="alert">{issue||invalid}</p>}
        {holding&&<p role="status">本次回执尚未确认。只读核对原操作，不重复发送。</p>}
        {result&&<p role="status">已核实新图 · v{result.version} · 记录 {result.id.slice(-8)}。</p>}
      </div>
      <footer className={dialogs.actions}>
        <button type="button" disabled={busy} onClick={close}>{holding?"暂不核对":result?"关闭":"取消"}</button>
        {holding&&<button type="button" disabled={busy} onClick={()=>void confirm(true)}>只读核对本次新建</button>}
        {!holding&&!result&&<button type="button" className={ui.unitCommit}
          disabled={locked||!preview||!confirmed||(preview.omittedCellSources>0&&!acceptedSources)}
          onClick={()=>void confirm()}>新建独立图</button>}
        {result&&<a href={"/builder/charts?open="+encodeURIComponent(result.id)}>打开图库新图</a>}
      </footer>
    </dialog>
  </>;
}
