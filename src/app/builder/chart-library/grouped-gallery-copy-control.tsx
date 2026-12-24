"use client";

import {useLayoutEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {CopyPlus} from "lucide-react";
import type {Item} from "../../../shared/work-items";
import { pinWorkDestination } from "../work-session-headers";
import {useUnsavedWarning} from "../use-unsaved-warning";
import styles from "../builder.module.css";
import dialogs from "../editor-dialog.module.css";
import ui from "./library.module.css";

type Group={firstObservation:number;total:number};
type Choice<M extends string>={mode:M;firstObservations:readonly number[]};
type Selection<M extends string>={library:string;item:Item;choice:Choice<M>};
type Receipt={id:string;version:number;preservedEdits:boolean};
type Capture<R> = { library: string; item: Item; frozen: Item; read: R; current: () => boolean };
export type GroupedGalleryProps={library?:string;base?:Item;disabled:boolean;matches:(base:Item)=>boolean};
export type GroupedGalleryConfig<M extends string,R,G extends Group>={
  marker:string;title:string;initialMode:M;modes:readonly (readonly [M,string])[];
  read:(raw:string)=>R;describe:(read:R,version:number)=>ReactNode;
  groups:(read:R,mode:M)=>readonly G[];groupLabel:(group:G)=>ReactNode;
  summary:(groups:readonly G[],selectedCount:number)=>ReactNode;
  preview:(selection:Selection<M>)=>ReactNode;
  create:(selection:Selection<M>,current:()=>boolean)=>Promise<Receipt>;
  verify:(selection:Selection<M>,current:()=>boolean)=>Promise<Receipt>;
  unconfirmed:(error:unknown)=>boolean;
};
const pageSize=20;
function message(error:unknown){return error instanceof Error?error.message:String(error);}

/** The native chart supplies its real grouping, preview and exact receipt
 * policy. The shared control cannot guess or split a group, change original
 * data, or resend an operation with an uncertain acknowledgment. */
export function GroupedGalleryCopyControl<M extends string,R,G extends Group>({
  library,base,disabled,matches,config,
}:GroupedGalleryProps&{config:GroupedGalleryConfig<M,R,G>}){
  const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),active=useRef(false);
  const owner=useRef({library,id:base?.id}),epoch=useRef(0),latestMatch=useRef(matches);
  const [capture,setCapture]=useState<Capture<R>>(),[mode,setMode]=useState<M>(config.initialMode);
  const [selected,setSelected]=useState<ReadonlySet<number>>(new Set()),[page,setPage]=useState(0);
  const [busy,setBusy]=useState(false),[pending,setPending]=useState(false),[receipt,setReceipt]=useState<Receipt>();
  const [issue,setIssue]=useState("");
  useUnsavedWarning(busy||pending||Boolean(capture&&selected.size&&!receipt));
  useLayoutEffect(()=>{
    latestMatch.current=matches;
    if(owner.current.library===library&&owner.current.id===base?.id)return;
    owner.current={library,id:base?.id};dialog.current?.close();epoch.current+=1;
    setCapture(undefined);setSelected(new Set());setReceipt(undefined);setPending(false);setBusy(false);setIssue("");setPage(0);
  },[matches,library,base?.id]);
  const groups=useMemo(()=>capture?config.groups(capture.read,mode):[],[capture,config,mode]);
  const totalPages=Math.max(1,Math.ceil(groups.length/pageSize));
  const picked=useMemo(()=>groups.filter(group=>selected.has(group.firstObservation)),[groups,selected]);
  const choice=useMemo<Choice<M>>(()=>({mode,firstObservations:[...selected].sort((a,b)=>a-b)}),[mode,selected]);
  const preview=useMemo(()=>{
    if(!capture||!selected.size)return {valid:false,error:"",label:null};
    try{return {valid:true,error:"",label:config.preview({library:capture.library,item:capture.frozen,choice})};}
    catch(error){return {valid:false,error:message(error),label:null};}
  },[capture,choice,selected,config]);
  const stale = Boolean(capture && (!capture.current() || !matches(capture.item)));
  function open(){
    if(!library||!base||disabled||active.current||!matches(base))return;
    if (pending && capture) {
      setCapture({ ...capture, current: pinWorkDestination(capture.library) });
      dialog.current?.showModal();
      return;
    }
    epoch.current+=1;setCapture(undefined);setSelected(new Set());setMode(config.initialMode);setPage(0);setReceipt(undefined);setPending(false);setIssue("");
    try{setCapture({library,current:pinWorkDestination(library),item:base,frozen:{...base,body:{...base.body}},read:config.read(base.body.document)});}
    catch(error){setIssue(message(error));}
    dialog.current?.showModal();
  }
  function close(){
    if(active.current)return;
    dialog.current?.close();
    if(!pending){epoch.current+=1;setCapture(undefined);setSelected(new Set());}
    trigger.current?.focus({preventScroll:true});
  }
  function toggle(first:number,on:boolean){
    if(receipt||pending||busy||stale)return;
    setIssue("");setSelected(previous=>{const next=new Set(previous);if(on)next.add(first);else next.delete(first);return next;});
  }
  function changeMode(value:M){
    if(receipt||pending||busy||!config.modes.some(([mode])=>mode===value))return;
    setMode(value);setSelected(new Set());setPage(0);setIssue("");
  }
  async function run(action: "create" | "verify") {
    const verifyOnly = action === "verify";
    if(!capture||active.current||receipt||(!verifyOnly&&(!preview.valid||stale)))return;
    const generation=epoch.current;
    const current=()=>Boolean(dialog.current?.open&&epoch.current===generation&&capture.current()&&
      (verifyOnly||latestMatch.current(capture.item))&&capture.item.id===capture.frozen.id&&
      capture.item.version===capture.frozen.version&&capture.item.body.document===capture.frozen.body.document);
    if(!current()){setIssue("工作库或原图已变化，请重新核对。");return;}
    active.current=true;setBusy(true);setIssue("");
    const selection={library:capture.library,item:capture.frozen,choice};
    try{
      const result=await (verifyOnly?config.verify(selection,current):config.create(selection,current));
      if(current()){setReceipt(result);setPending(false);}
    }catch(error){
      if(epoch.current===generation){setIssue(message(error));if(config.unconfirmed(error)||verifyOnly)setPending(true);}
    }finally{active.current=false;if(epoch.current===generation)setBusy(false);}
  }
  if(!library||!base)return null;
  return <>
    <button type="button" id="library-editable-copy" ref={trigger} className={styles.iconBtn} disabled={disabled} onClick={open}>
      <CopyPlus size={14}/>复制到 Studio…</button>
    <dialog ref={dialog} className={`${dialogs.panel} ${styles.formControls}`} data-export-exclude="true" aria-labelledby={config.marker+"-copy-title"}
      onCancel={event=>{event.preventDefault();close();}}>
      <h2 id={config.marker+"-copy-title"}>{config.title}</h2>
      {capture&&<>
        {config.describe(capture.read,capture.item.version)}
        <label>选择口径 <select id={config.marker+"-copy-mode"} aria-label="选择口径" value={mode} disabled={busy||pending||!!receipt}
          onChange={event=>changeMode(event.currentTarget.value as M)}>
          {config.modes.map(([value,name])=><option key={value} value={value}>{name}</option>)}
        </select></label>
        {config.summary(picked,selected.size)}
        <div className={ui.observationRoster} role="group" aria-label="完整原始观测队列">
          {groups.slice(page*pageSize,(page+1)*pageSize).map(group=><label key={group.firstObservation}>
            <input type="checkbox" id={config.marker+"-copy-group-"+group.firstObservation} checked={selected.has(group.firstObservation)} disabled={busy||pending||!!receipt||stale}
              onChange={event=>toggle(group.firstObservation,event.currentTarget.checked)}/>
            <span>{config.groupLabel(group)}</span>
          </label>)}
        </div>
        {totalPages > 1 && <div className={ui.editableCopyActions}>
          <button type="button" id={config.marker+"-copy-previous"} className={styles.iconBtn} disabled={page===0||busy} onClick={()=>setPage(n=>n-1)}>上一页</button>
          <span>第 {page+1} / {totalPages} 页 · 全部 {groups.length} 组，跨页保留选择</span>
          <button type="button" id={config.marker+"-copy-next"} className={styles.iconBtn} disabled={page+1>=totalPages||busy} onClick={()=>setPage(n=>n+1)}>下一页</button>
        </div>}
        {preview.valid&&preview.label}
        {preview.error&&<p role="alert">{preview.error}</p>}
        {stale&&!pending&&<p role="alert">原作品版本已变化，请重新打开。</p>}
      </>}
      {issue&&<p role="alert">{issue}</p>}
      {pending&&<p>未核对创建回执。只读核对已发操作，不重复创建。</p>}
      {receipt&&<p role="status">副本已核实 · v{receipt.version}{receipt.preservedEdits?" · 保留已有编辑，未覆盖":""}</p>}
      <div className={ui.editableCopyActions}>
        <button type="button" id={config.marker+"-copy-close"} className={styles.iconBtn} disabled={busy} onClick={close}>{pending?"暂不核对":receipt?"关闭":"取消"}</button>
        {capture&&!receipt&&!pending&&<button type="button" id={config.marker+"-copy-create"} className={styles.presetApplyBtn}
          disabled={busy||stale||!preview.valid} onClick={() => void run("create")}>创建独立副本</button>}
        {pending&&<button type="button" id={config.marker+"-copy-verify"} className={styles.presetApplyBtn} disabled={busy} onClick={() => void run("verify")}>核对本次创建</button>}
        {receipt&&<button type="button" id={config.marker+"-copy-open"} className={styles.presetApplyBtn} onClick={()=>{
          if(!capture||!capture.current()){setIssue("工作库已变化。");return;}
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/builder/studio?open="+encodeURIComponent(receipt.id)+"&protected="+config.marker);
        }}>到 Studio 编辑副本</button>}
      </div>
    </dialog>
  </>;
}
