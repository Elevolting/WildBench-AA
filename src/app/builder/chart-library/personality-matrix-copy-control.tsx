"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Item } from "../../../shared/work-items";
import { emptyPersonalitySelection, inspectPersonalityCopy, preparePersonalityCopyConfirmation, samePersonalitySource }
  from "../personality-raw-matrix-browser-model";
import { useUnsavedWarning } from "../use-unsaved-warning";
import { joinedHeaders } from "../work-session-headers";
import { ProtectedMatrixSaveUnconfirmed } from "../studio/_matrix/studio-protected-matrix-transport";
import { prepareGalleryPersonalityCopy } from "./create-personality-editable-copy";
import styles from "../builder.module.css";
import fieldStyles from "../editor-fields.module.css";
import dialogs from "../editor-dialog.module.css";
import ui from "./library.module.css";

type Props={library?:string;item?:Item;disabled?:boolean;matches?:(source:Item)=>boolean;prepare?:typeof prepareGalleryPersonalityCopy};
type Roster=ReturnType<typeof inspectPersonalityCopy>;
type Attempt=Awaited<ReturnType<typeof prepareGalleryPersonalityCopy>>;
type Selection=Parameters<typeof preparePersonalityCopyConfirmation>[1];

function text(error:unknown){return error instanceof Error?error.message:String(error);}
const empty=()=>({...emptyPersonalitySelection});
const originalValue=(value:number|null)=>value===null?"—（缺测）":String(value);
const ordinal=(value:string)=>value===""?null:Number(value);

export function PersonalityMatrixCopyControl(props:Props){
  const {library,item,disabled=false,matches,prepare=prepareGalleryPersonalityCopy}=props;
  const [open,setOpen]=useState(false),[roster,setRoster]=useState<Roster>(),[selection,setSelection]=useState<Selection>(empty);
  const [busy,setBusy]=useState(false),[issue,setIssue]=useState(""),[pending,setPending]=useState(false);
  const [result,setResult]=useState<{id:string;version:number}>();
  const state=useRef({busy:false,alive:false,serial:0,readOnly:false});
  const captured=useRef<Item|undefined>(undefined),attempt=useRef<Attempt|undefined>(undefined);
  const [capturedItem,setCapturedItem]=useState<Item>();
  const currentProps=useRef({library,item,disabled,matches});
  const button=useRef<HTMLButtonElement>(null),modal=useRef<HTMLDialogElement>(null),uid=useId();
  useEffect(()=>{const lifetime=state.current;lifetime.alive=true;return()=>{lifetime.alive=false;};},[]);
  useLayoutEffect(()=>{currentProps.current={library,item,disabled,matches};},[library,item,disabled,matches]);
  useLayoutEffect(()=>{const d=modal.current;if(open&&d&&!d.open){d.showModal();return()=>d.close();}},[open]);
  useUnsavedWarning(busy||pending||Boolean(open&&selection.includeFullPool&&!result));
  const stale=Boolean(roster&&(!library||!item||!samePersonalitySource(roster.original,library,item)||
    !capturedItem||matches?.(capturedItem)===false));
  const enough=selection.includeFullPool&&(
    roster?.kind==="fingerprint"?selection.first!==null:
    roster?.kind==="trait-elo"?selection.first!==null&&selection.second!==null&&selection.first!==selection.second:true);

  function start(){
    if(state.current.busy)return;
    if(pending&&attempt.current&&roster){if(library===roster.original.library)setOpen(true);return;}
    if(!library||!item||disabled||matches?.(item)===false)return;
    state.current.serial++;captured.current=item;setCapturedItem(item);attempt.current=undefined;
    setIssue("");setResult(undefined);setSelection(empty());setRoster(undefined);setOpen(true);
    try{setRoster(inspectPersonalityCopy(library,item));}catch(error){setIssue(text(error));}
  }
  function close(){
    if(state.current.busy)return;
    setOpen(false);button.current?.focus({preventScroll:true});
    if(pending)return;
    state.current.serial++;captured.current=undefined;setCapturedItem(undefined);attempt.current=undefined;
    setRoster(undefined);setIssue("");setSelection(empty());
  }

  async function confirm(verifyOnly=false){
    if(!roster||result||state.current.busy||(verifyOnly?!attempt.current:pending||disabled||stale||!enough))return;
    const ticket=state.current.serial, original=roster.original;
    state.current.readOnly=verifyOnly;
    const active=()=>{
      const fresh=currentProps.current;
      return state.current.alive&&state.current.serial===ticket&&fresh.library===original.library&&
        joinedHeaders()["X-WildBench-Library"]===original.library&&(state.current.readOnly||
          (!fresh.disabled&&fresh.item!==undefined&&samePersonalitySource(original,original.library,fresh.item)&&
           captured.current!==undefined&&fresh.matches?.(captured.current)!==false));
    };
    if(!active()){state.current.readOnly=false;setIssue("原工作库或作品已切换。");return;}
    state.current.busy=true;setBusy(true);setIssue("");
    let task=attempt.current;
    try{
      if(!verifyOnly){
        const confirmation=await preparePersonalityCopyConfirmation(roster,selection);
        if(!active())return;
        task=await prepare(confirmation,active);attempt.current=task;
      }
      if(!task||!active())return;
      const verified=await (verifyOnly?task.verify():task.commit());
      if(active()){setResult(verified);setPending(false);attempt.current=undefined;}
      else if(state.current.alive&&state.current.serial===ticket){setPending(true);setIssue("源图已切换；保留原操作，只核对回执。");}
    }catch(error){
      if(state.current.alive&&state.current.serial===ticket){
        setIssue(text(error));
        if(task&&(verifyOnly||error instanceof ProtectedMatrixSaveUnconfirmed))setPending(true);
        else attempt.current=undefined;
      }
    }finally{
      state.current.readOnly=false;state.current.busy=false;
      if(state.current.alive&&state.current.serial===ticket)setBusy(false);
    }
  }
  if(!pending&&(!item||!library))return null;
  function chooser(label:string,key:"first"|"second"){
    return <label className={fieldStyles.field}>{label}<select value={selection[key]??""}
      onChange={event=>{const value=ordinal(event.currentTarget.value);setIssue("");setSelection(prev=>({...prev,[key]:value}));}}>
      <option value="">明确选择原记录</option>
      {roster?.pool.map(row=><option key={row.sourceOrdinal} value={row.sourceOrdinal-1}>
        第 {row.sourceOrdinal} 条 · {row.name} · {row.provider} · {row.group}</option>)}
    </select></label>;
  }
  return <>
    <button id="library-editable-copy" ref={button} type="button" className={styles.iconBtn}
      disabled={open||(pending?library!==roster?.original.library:disabled)} onClick={start}>
      {pending?"核对未确认的人格副本…":"核对人格原值副本…"}
    </button>
    {open&&<dialog ref={modal} aria-labelledby={uid+"-title"} className={`${dialogs.panel} ${styles.formControls} ${ui.editableCopyDialog}`}
      data-export-exclude="true" onCancel={event=>{event.preventDefault();close();}}>
      <h3 id={uid+"-title"}>确认完整原特质输入池</h3>
      {roster&&<>
        <p style={{overflowWrap:"anywhere"}}>「{roster.title}」 · v{roster.original.version} · {roster.pool.length} 条原记录 · {roster.traits.length} 个特质</p>
        <p>保留完整池、原始顺序、原作者文字和原权重。聚类、标准分、百分位或胜率只作为派生图，不作为原值保存。</p>
        <fieldset disabled={busy||pending||disabled||stale||!!result} style={{minWidth:0}}>
          <legend>完整池与原模型选择</legend>
          <label><input type="checkbox" checked={selection.includeFullPool} onChange={event=>{
            const includeFullPool=event.currentTarget.checked;setIssue("");setSelection(prev=>({...prev,includeFullPool}));}}/>
            保留全部原记录及原特质，不以子集重算</label>
          {roster.kind==="fingerprint"&&chooser("指纹模型","first")}
          {roster.kind==="trait-elo"&&<>{chooser("Elo 左侧 A","first")}{chooser("Elo 右侧 B","second")}</>}
          {roster.kind==="trait-elo"&&selection.first!==null&&selection.first===selection.second&&<p role="alert">请选择两条不同的原记录。</p>}
        </fieldset>
        <details open><summary>逐条核对原记录（同名不合并，0 是原值）</summary>
          <ol className={ui.editableCopyRoster} aria-label="完整原输入池">{roster.pool.map(row=><li key={row.sourceOrdinal} style={{overflowWrap:"anywhere"}}>
            第 {row.sourceOrdinal} 条 · {row.name} · {row.provider} · {row.group}
            <details><summary>原特质值</summary><ul>{row.raw.map((value,i)=>
              <li key={i}>{roster.traits[i].label}：{originalValue(value)}</li>)}</ul></details>
          </li>)}</ol>
        </details>
        <details><summary>全部原特质列与原权重（只读）</summary><ol>{roster.traits.map((axis,i)=><li key={i} style={{overflowWrap:"anywhere"}}>
          {axis.label} · {axis.unit??"单位未登记"} · {axis.better==="lower"?"越低越好":"越高越好"}
          {roster.kind==="personality-ranking"?" · "+(roster.rawRankingWeights===undefined?"原稿未登记权重":"原权重 "+roster.rawRankingWeights[i]):""}
        </li>)}</ol></details>
      </>}
      {stale&&<p role="alert">原图或版本已变，不能另建。</p>}
      {!!issue&&<p role="alert">{issue}</p>}
      {pending&&<p role="status">只读取本次创建的回执，不再发送。</p>}
      {result&&<p role="status">已核对独立副本 · v{result.version}</p>}
      <div className={dialogs.actions}>
        <button type="button" className={styles.chipBtn} disabled={busy} onClick={close}>{pending?"暂不核对":result?"关闭":"取消"}</button>
        {!result&&!pending&&<button type="button" className={styles.presetApplyBtn}
          disabled={busy||disabled||stale||!roster||!enough} onClick={()=>void confirm()}>{busy?"正在核对…":"确认完整池与已选模型"}</button>}
        {pending&&<button type="button" className={styles.presetApplyBtn} disabled={busy} onClick={()=>void confirm(true)}>只读核对本次创建</button>}
        {result&&<a className={styles.presetApplyBtn} href={"/builder/studio?open="+encodeURIComponent(result.id)+"&protected=personality"}>到 Studio 编辑副本</a>}
      </div>
    </dialog>}
  </>;
}
