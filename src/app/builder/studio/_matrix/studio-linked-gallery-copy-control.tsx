"use client";
import {useLayoutEffect,useMemo,useRef,useState} from "react";
import type {Item} from "../../../../shared/work-items";
import {readLinkedMatrixWorkDocument,type LinkedMatrixWorkDocument} from "../../../../shared/matrix-linked-work";
import {linkedEditGroups} from "./studio-linked-edit-draft";
import {joinedHeaders} from "../../work-session-headers";
import {useUnsavedWarning} from "../../use-unsaved-warning";
import styles from "../../builder.module.css";
import dialogs from "../../editor-dialog.module.css";
import ui from "./matrix-rect-paste-control.module.css";

type Receipt={id:string;version:number};
type Attempt={id:string;commit:()=>Promise<Receipt>;verify:()=>Promise<Receipt>};
type Selection={library:string;item:Item;selectedStableRowIds:readonly string[]};
export type LinkedReversePrepare=(selection:Selection,current:()=>boolean)=>Promise<Attempt>;
type Props={library:string;base:Item;disabled:boolean;matches:(base:Item)=>boolean;prepare:LinkedReversePrepare};
type Capture={library:string;item:Item;frozen:Item;document:LinkedMatrixWorkDocument};
function message(error:unknown){return error instanceof Error?error.message:String(error);}

export function StudioLinkedGalleryCopyControl({library,base,disabled,matches,prepare}:Props){
  const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),active=useRef(false);
  const owner=useRef({library,id:base.id}),epoch=useRef(0),latestMatch=useRef(matches);
  const attempt=useRef<Attempt|undefined>(undefined),readingOnly=useRef(false);
  const [capture,setCapture]=useState<Capture>(),[chosen,setChosen]=useState<ReadonlySet<string>>(new Set());
  const [busy,setBusy]=useState(false),[pending,setPending]=useState(false),[saved,setSaved]=useState<Receipt>();
  const [issue,setIssue]=useState("");
  useUnsavedWarning(busy||pending||Boolean(capture&&chosen.size&&!saved));
  useLayoutEffect(()=>{
    latestMatch.current=matches;
    if(owner.current.library===library&&owner.current.id===base.id)return;
    owner.current={library,id:base.id};epoch.current+=1;dialog.current?.close();attempt.current=undefined;
    setCapture(undefined);setChosen(new Set());setPending(false);setSaved(undefined);setBusy(false);setIssue("");
  },[library,base.id,matches]);
  const groups=useMemo(()=>capture?linkedEditGroups(capture.document):[],[capture]);
  const ids=useMemo(()=>groups.flatMap(group=>chosen.has(group.name)?group.points.map(point=>point.rowId):[]),[groups,chosen]);
  const stale=Boolean(capture&&!matches(capture.item));
  function open(){
    if(disabled||active.current||!matches(base))return;
    if(pending&&capture&&attempt.current){dialog.current?.showModal();return;}
    epoch.current+=1;setChosen(new Set());setSaved(undefined);setPending(false);setIssue("");attempt.current=undefined;
    try{
      const frozen={...base,body:{...base.body}},document=readLinkedMatrixWorkDocument(frozen.body.document);
      if(document.source.library!==library)throw new Error("原工作库来源未能核实。");
      setCapture({library,item:base,frozen,document});
    }catch(error){setCapture(undefined);setIssue(message(error));}
    dialog.current?.showModal();
  }
  function close(){
    if(active.current)return;
    dialog.current?.close();
    if(!pending){epoch.current+=1;setCapture(undefined);setChosen(new Set());attempt.current=undefined;}
    trigger.current?.focus({preventScroll:true});
  }
  async function confirm(verifyOnly=false){
    if(!capture||active.current||saved||(!verifyOnly&&(!ids.length||stale)))return;
    const generation=epoch.current;readingOnly.current=verifyOnly;
    const current=()=>Boolean(dialog.current?.open&&epoch.current===generation&&joinedHeaders()["X-WildBench-Library"]===capture.library&&
      (readingOnly.current||latestMatch.current(capture.item))&&capture.item.id===capture.frozen.id&&
      capture.item.version===capture.frozen.version&&capture.item.body.document===capture.frozen.body.document);
    if(!current()){readingOnly.current=false;setIssue("原矩阵或工作库已变化。");return;}
    active.current=true;setBusy(true);setIssue("");
    let task=attempt.current;
    try {
      if(!verifyOnly&&!task){task=await prepare({library:capture.library,item:capture.frozen,selectedStableRowIds:ids},current);attempt.current=task;}
      if(!task||!current())return;
      const result=await(verifyOnly?task.verify():task.commit());
      if(current()){setSaved(result);setPending(false);attempt.current=undefined;}
    }catch(error){if(epoch.current===generation){setIssue(message(error));if(task)setPending(true);}}
    finally{readingOnly.current=false;active.current=false;if(epoch.current===generation)setBusy(false);}
  }
  return <>
    <button type="button" id="studio-linked-copy-gallery" ref={trigger} className={styles.chipBtn} disabled={disabled} onClick={open}>复制回图表库…</button>
    <dialog ref={dialog} aria-labelledby="linked-gallery-title" className={`${dialogs.panel} ${ui.dialog} ${ui.rectangleDialog} ${ui.unitDialog}`}
      onCancel={event=>{event.preventDefault();close();}}>
      <header><h2 id="linked-gallery-title">复制回原生可编辑档位连线</h2></header>
      <div className={ui.rectangleBody}>
        {capture&&<>
          <p>原值矩阵「{capture.document.draft.spec.title}」 · v{capture.item.version}。必须选完整连线系列，不拆分点或改变原顺序。</p>
          <p>X：{capture.document.linkage.x.label} · {capture.document.linkage.x.unit??"单位未登记"}；
            Y：{capture.document.linkage.y.label} · {capture.document.linkage.y.unit??"单位未登记"}。</p>
          <fieldset className={ui.matrixCopyChoices} disabled={busy||pending||!!saved||stale}>
            <legend>已选 {chosen.size} 组 / {ids.length} 条原记录</legend>
            {groups.map(group=><label key={group.name}><input type="checkbox" checked={chosen.has(group.name)} onChange={event=>{
              const on=event.target.checked;setChosen(old=>{const next=new Set(old);if(on)next.add(group.name);else next.delete(group.name);return next;});
            }}/><span>{group.name} · {group.points.length} 条 · {group.explicitOrder?"原明示顺序":"原图原序"}</span></label>)}
          </fieldset>
          <p>保留原轴、作者、每个稳定来源、样本 0 与缺测。源矩阵与原图不动；普通图表JSON不附私有绑定。</p>
        </>}
        {stale&&!pending&&<p role="alert">原矩阵版本已变化，请重新打开。</p>}
        {issue&&<p role="alert">{issue}</p>}
        {pending&&<p>本次创建未确认，可只读核对同一个操作，不重发。</p>}
        {saved&&<p role="status">原生连线副本已核实 · v{saved.version}</p>}
      </div>
      <footer className={dialogs.actions}>
        <button type="button" disabled={busy} onClick={close}>{pending?"暂不核对":saved?"关闭":"取消复制"}</button>
        {!saved&&!pending&&<button type="button" className={ui.unitCommit} disabled={busy||stale||!ids.length} onClick={()=>void confirm()}>创建独立图表副本</button>}
        {pending&&<button type="button" className={ui.unitCommit} disabled={busy} onClick={()=>void confirm(true)}>核对本次创建</button>}
        {saved&&<a href={"/builder/charts?open="+encodeURIComponent(saved.id)+"&protected=linked"}>打开图库副本</a>}
      </footer>
    </dialog>
  </>;
}
