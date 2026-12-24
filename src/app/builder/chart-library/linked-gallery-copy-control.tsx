"use client";

import { useLayoutEffect,useMemo,useRef,useState } from "react";
import { CopyPlus } from "lucide-react";
import type { Item } from "../../../shared/work-items";
import type { XYChartSpec } from "../../../shared/charts/chart-spec";
import { readChartDocument } from "../../../shared/charts/chart-document";
import { planEditableLinkedMatrixCopy } from "../../../shared/charts/linked-matrix-copy";
import { joinedHeaders } from "../work-session-headers";
import { useUnsavedWarning } from "../use-unsaved-warning";
import styles from "../builder.module.css";
import dialogs from "../editor-dialog.module.css";
import ui from "./library.module.css";

type Receipt={id:string;version:number};
type Attempt={id:string;commit:()=>Promise<Receipt>;verify:()=>Promise<Receipt>};
type Prepare=(selection:{library:string;item:Item;originalIndices:readonly number[]},current:()=>boolean)=>Promise<Attempt>;
type Props={library?:string;base?:Item;disabled:boolean;matches:(base:Item)=>boolean;prepare:Prepare};
type Capture={library:string;item:Item;frozen:Item;spec:XYChartSpec};
function captureSource(library:string,item:Item):Capture{
  const {spec}=readChartDocument(item.body.document);
  if(spec.kind!=="linked"||spec.x.format==="date"||spec.y.format==="date")throw new TypeError("请选择双数值轴的原生档位连线。");
  return {library,item,frozen:{...item,body:{...item.body}},spec};
}
function roster(spec:XYChartSpec){
  const groups=new Map<string,number[]>();
  spec.points.forEach((point,i)=>{const indices=groups.get(point.series)??[];indices.push(i);groups.set(point.series,indices);});
  return [...groups.entries()].map(([name,indices])=>({name,indices}));
}
function message(error:unknown){return error instanceof Error?error.message:String(error);}

export function LinkedGalleryCopyControl({library,base,disabled,matches,prepare}:Props){
  const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),active=useRef(false);
  const epoch=useRef(0),latestMatch=useRef(matches);
  const owner=useRef({library,id:base?.id});
  const attemptRef=useRef<Attempt|undefined>(undefined),checkingOnly=useRef(false);
  const [capture,setCapture]=useState<Capture>(),[chosen,setChosen]=useState<ReadonlySet<string>>(new Set());
  const [busy,setBusy]=useState(false),[pending,setPending]=useState(false),[receipt,setReceipt]=useState<Receipt>();
  const [issue,setIssue]=useState("");
  useUnsavedWarning(busy||pending||Boolean(capture&&chosen.size&&!receipt));
  useLayoutEffect(()=>{
    latestMatch.current=matches;
    if(owner.current.library===library&&owner.current.id===base?.id)return;
    owner.current={library,id:base?.id};epoch.current+=1;dialog.current?.close();
    attemptRef.current=undefined;setCapture(undefined);setChosen(new Set());setPending(false);setReceipt(undefined);setIssue("");setBusy(false);
  },[matches,library,base?.id]);
  const groups=useMemo(()=>capture?roster(capture.spec):[],[capture]);
  const indices=useMemo(()=>groups.flatMap(group=>chosen.has(group.name)?group.indices:[]).sort((a,b)=>a-b),[groups,chosen]);
  const preview=useMemo(()=>{
    if(!capture||!indices.length)return {valid:false,message:""};
    try{planEditableLinkedMatrixCopy(capture.frozen.body.document,indices,(role,i)=>role+"-linked-preview-"+i);return {valid:true,message:""};}
    catch(error){return {valid:false,message:message(error)};}
  },[capture,indices]);
  const stale=Boolean(capture&&!matches(capture.item));
  function open(){
    if(!library||!base||disabled||active.current||!matches(base))return;
    if(pending&&capture&&attemptRef.current){dialog.current?.showModal();return;}
    epoch.current+=1;attemptRef.current=undefined;setCapture(undefined);setPending(false);setReceipt(undefined);setChosen(new Set());setIssue("");
    try{setCapture(captureSource(library,base));}catch(error){setIssue(message(error));}
    dialog.current?.showModal();
  }
  function close(){
    if(active.current)return;
    dialog.current?.close();
    // Closing an ambiguous result does not drop its exact attempt. On the
    // next open of this source the user may continue the same read-only check.
    if(!pending){epoch.current+=1;attemptRef.current=undefined;setCapture(undefined);setChosen(new Set());}
    trigger.current?.focus({preventScroll:true});
  }
  function toggle(group:string,on:boolean){
    setIssue("");
    setChosen(old=>{const next=new Set(old);if(on)next.add(group);else next.delete(group);return next;});
  }
  async function save(verifyOnly=false){
    if(!capture||active.current||receipt||(!verifyOnly&&(!preview.valid||stale)))return;
    const selection=epoch.current;
    checkingOnly.current=verifyOnly;
    const current=()=>Boolean(dialog.current?.open&&selection===epoch.current&&
      (checkingOnly.current||latestMatch.current(capture.item))&&capture.item.id===capture.frozen.id&&capture.item.version===capture.frozen.version&&
      capture.item.body.document===capture.frozen.body.document&&joinedHeaders()["X-WildBench-Library"]===capture.library);
    if(!current()){checkingOnly.current=false;setIssue("原图或工作库已变化，请重新打开。");return;}
    active.current=true;setBusy(true);setIssue("");
    let attempt=attemptRef.current;
    try{
      if(verifyOnly){if(!attempt)return;}
      else if(!attempt){attempt=await prepare({library:capture.library,item:capture.frozen,originalIndices:indices},current);attemptRef.current=attempt;}
      if(!current()||!attempt)return;
      const result=await (verifyOnly?attempt.verify():attempt.commit());
      if(current()){setReceipt(result);setPending(false);attemptRef.current=undefined;}
    }catch(error){
      if(current()){setIssue(message(error));if(attempt){setPending(true);attemptRef.current=attempt;}}
    }finally{
      checkingOnly.current=false;active.current=false;if(selection===epoch.current)setBusy(false);
    }
  }
  if(!library||!base)return null;
  return <>
    <button type="button" id="library-editable-copy" ref={trigger} className={styles.iconBtn} disabled={disabled} onClick={open}><CopyPlus size={14}/>复制到 Studio…</button>
    <dialog ref={dialog} aria-labelledby="linked-copy-title" className={`${dialogs.panel} ${styles.formControls} ${ui.editableCopyDialog}`} data-export-exclude="true"
      onCancel={event=>{event.preventDefault();close();}}>
      <h2 id="linked-copy-title">复制完整档位连线为可编辑原值</h2>
      {capture&&<>
        <p>原图「{capture.spec.title}」 · v{capture.item.version}。必须选完整系列，不能删除中间档位；同坐标不合并。</p>
        <p>X：{capture.spec.x.label} · {capture.spec.x.unit??"单位未登记"}；Y：{capture.spec.y.label} · {capture.spec.y.unit??"单位未登记"}。</p>
        <p>选中 {chosen.size} 个完整系列、{indices.length} 条原观测；保留原始顺序、原样本数及 0 / 缺测。</p>
        <div className={ui.editableCopyRoster} aria-label="原图完整连线系列">
          {groups.map(group=><fieldset key={group.name} disabled={busy||pending||Boolean(receipt)||stale} style={{minWidth:0}}>
            <legend><label><input type="checkbox" checked={chosen.has(group.name)}
              disabled={group.indices.length>200} onChange={event=>toggle(group.name,event.currentTarget.checked)}/>
              系列 {group.name} · {group.indices.length} 条</label></legend>
            {group.indices.map(i=>{
              const point=capture.spec.points[i];
              return <p key={i}>原记录 {i+1} · {point.name} · {point.provider} · X {String(point.x)} / Y {String(point.y)} ·
                样本 {point.samples===undefined?"—":String(point.samples)} · {point.order===undefined?"按原序":"原顺序 "+point.order}</p>;
            })}
          </fieldset>)}
        </div>
        {stale&&!pending&&<p role="alert">原图版本已变化，请重新打开。</p>}
        {preview.message&&<p role="alert">{preview.message}</p>}
      </>}
      {issue&&<p role="alert">{issue}</p>}
      {receipt&&<p role="status">副本已保存或已核实 · v{receipt.version}</p>}
      {pending&&<p>尚未核对本次创建结果。只读核对同一操作，不重新提交。</p>}
      <div className={dialogs.actions}>
        <button type="button" className={styles.iconBtn} disabled={busy} onClick={close}>{receipt?"关闭":pending?"暂不核对":"取消"}</button>
        {capture&&!receipt&&!pending&&<button type="button" className={styles.presetApplyBtn}
          disabled={busy||stale||!preview.valid} onClick={()=>void save()}>创建独立副本</button>}
        {pending&&<button type="button" className={styles.presetApplyBtn} disabled={busy} onClick={()=>void save(true)}>核对本次创建</button>}
        {receipt&&<button type="button" className={styles.presetApplyBtn} onClick={()=>{
          if(!capture||joinedHeaders()["X-WildBench-Library"]!==capture.library){setIssue("工作库已切换。");return;}
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/builder/studio?open="+encodeURIComponent(receipt.id)+"&protected=linked");
        }}>到 Studio 编辑副本</button>}
      </div>
    </dialog>
  </>;
}
