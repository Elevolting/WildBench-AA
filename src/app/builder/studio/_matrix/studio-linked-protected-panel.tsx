"use client";

import { useEffect,useRef,useState } from "react";
import type { Item } from "../../../../shared/work-items";
import { readLinkedMatrixWorkDocument,projectPublicLinkedMatrixWork,type LinkedMatrixWorkDocument } from "../../../../shared/matrix-linked-work";
import { serializeChartDocument, defaultChartAppearance } from "../../../../shared/charts/chart-document";
import { WorkspaceHeader,WorkspaceMain } from "../../workspace-header";
import { joinedHeaders } from "../../work-session-headers";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { downloadJson } from "../../download-json";
import { exportChartPng } from "../../chart-library/export-chart-png";
import { StudioLinkedMatrixEditor } from "./studio-linked-matrix-editor";
import { StudioLinkedFigure } from "./studio-linked-figure";
import { StudioLinkedGalleryCopyControl, type LinkedReversePrepare } from "./studio-linked-gallery-copy-control";
import paint from "./studio-timeline-protected-panel.module.css";
import linkedPaint from "./studio-linked-protected-panel.module.css";
import styles from "../../builder.module.css";

type SaveAttempt={commit:()=>Promise<Item>;verify:()=>Promise<Item>};
type Props={
  library:string;id:string;
  read:(library:string,id:string,current?:()=>boolean)=>Promise<Item>;
  prepareSave:(library:string,base:Item,nextText:string,operationId:string,current?:()=>boolean)=>SaveAttempt|Promise<SaveAttempt>;
  prepareReverse?:LinkedReversePrepare;
};
type Session={item:Item;document:LinkedMatrixWorkDocument;undo:string[]};
type Pending={attempt:SaveAttempt;base:Session;mode:"edit"|"undo"};

function asSession(item:Item,library:string,id:string,undo:string[]):Session{
  const document=readLinkedMatrixWorkDocument(item.body.document);
  if(item.id!==id||item.body.id!==id||item.body.kind!=="matrix"||document.source.library!==library)
    throw new Error("档位连线的工作库或来源身份不能核实。");
  return {item,document,undo};
}
function message(issue:unknown){return issue instanceof Error?issue.message:String(issue);}

/** A private linked workspace, never passed to the ordinary matrix session. */
export function StudioLinkedProtectedPanel({library,id,read,prepareSave,prepareReverse}:Props){
  const [session,setSession]=useState<Session>();
  const live=useRef<Session|undefined>(undefined),lease=useRef(false),active=useRef(false);
  const pendingRef=useRef<Pending|undefined>(undefined);
  const [pending,setPending]=useState<Pending>(),[editing,setEditing]=useState(false),[dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false),[issue,setIssue]=useState(""),[report,setReport]=useState("");
  const [reload,setReload]=useState(0);
  const card=useRef<HTMLElement>(null);
  const validScope=()=>lease.current&&joinedHeaders()["X-WildBench-Library"]===library;
  useUnsavedWarning(dirty||busy||Boolean(pending));
  useEffect(()=>{
    let current=true;lease.current=true;
    const scope=()=>current&&joinedHeaders()["X-WildBench-Library"]===library;
    void read(library,id,scope).then(item=>{
      if(scope()){const next=asSession(item,library,id,[]);live.current=next;setSession(next);setReport("已核对工作库 · v"+item.version);}
    }).catch(error=>{if(current)setIssue(message(error));});
    return ()=>{current=false;lease.current=false;live.current=undefined;};
  },[library,id,read,reload]);
  function accept(base:Session,item:Item,mode:Pending["mode"]){
    if(!validScope()||live.current!==base)return false;
    const history=mode==="undo"?base.undo.slice(0,-1):item.version>base.item.version?[...base.undo,base.item.body.document]:base.undo;
    const next=asSession(item,library,id,history);live.current=next;setSession(next);
    pendingRef.current=undefined;setPending(undefined);setEditing(false);setDirty(false);
    setReport((mode==="undo"?"已撤销":item.version>base.item.version?"已保存原值":"原值未变化")+" · v"+item.version);
    return true;
  }
  async function save(wire:string,mode:"edit"|"undo"){
    const base=live.current;
    if(!base||active.current||pendingRef.current||!validScope())return false;
    const current=()=>validScope()&&live.current===base;
    active.current=true;setBusy(true);setIssue("");setReport("");
    let attempt:SaveAttempt|undefined;
    try{
      attempt=await prepareSave(library,base.item,wire,"linked-"+mode+"-"+crypto.randomUUID(),current);
      if(!current())return false;
      const result=await attempt.commit();
      return accept(base,result,mode);
    }catch(error){
      if(current()){
        setIssue(message(error));
        // A commit error can mean the server stored a revision before the
        // reply was lost. Never authorize a new operation until exact readback.
        if(attempt){const hold={attempt,base,mode};pendingRef.current=hold;setPending(hold);}
      }
      return false;
    }finally{active.current=false;if(validScope())setBusy(false);}
  }
  async function verify(){
    const hold=pendingRef.current;
    if(!hold||active.current||live.current!==hold.base||!validScope())return;
    active.current=true;setBusy(true);setIssue("");
    try{const item=await hold.attempt.verify();accept(hold.base,item,hold.mode);}
    catch(error){if(validScope())setIssue(message(error));}
    finally{active.current=false;if(validScope())setBusy(false);}
  }
  function discardAndRead(){
    if(active.current)return;
    pendingRef.current=undefined;setPending(undefined);setEditing(false);setDirty(false);
    live.current=undefined;setSession(undefined);setIssue("");setReport("");setReload(v=>v+1);
  }
  async function exportSaved(kind:"png"|"private"|"public"){
    const base=live.current;
    if(!base||active.current||dirty||pendingRef.current||!validScope())return;
    const current=()=>validScope()&&live.current===base;
    const verifyHead=async()=>{
      const actual=await read(library,id,current);
      if(!current()||actual.version!==base.item.version||actual.body.document!==base.item.body.document)
        throw new Error("已保存的档位原值版本已变化，先重新读回。");
    };
    active.current=true;setBusy(true);setIssue("");
    try{
      await verifyHead();
      if(kind==="private")downloadJson(base.item.body.document,"wildbench-linked-v1.json");
      else if(kind==="public"){
        const spec=projectPublicLinkedMatrixWork(base.document);
        downloadJson(serializeChartDocument({spec,appearance:{...defaultChartAppearance,
          ...(spec.x.unit||spec.y.unit?{showRegisteredAxisUnits:true as const}:{})}}),"linked-chart-visual.json");
      }else{
        if(!card.current)throw new Error("无法取得图形的实际预览。");
        await exportChartPng(card.current,"wildbench-linked-snapshot.png","#ffffff",verifyHead);
      }
      if(current())setReport("已导出核实的 v"+base.item.version);
    }catch(error){if(current())setIssue(message(error));}
    finally{active.current=false;if(validScope())setBusy(false);}
  }
  return <WorkspaceMain className={styles.workspace+" "+paint.workspace}>
    <WorkspaceHeader current="studio" guardStudioExit actions={null} showWorkVersion={false}
      hasUnsavedChangesAction={()=>dirty||active.current||Boolean(pendingRef.current)} commandBusyAction={()=>active.current}/>
    <div className={paint.page+" "+linkedPaint.page} id="studio-linked-protected" data-id={session?.item.id} data-version={session?.item.version} aria-busy={busy}>
      <header className={paint.panelHead}>
        <div><h1>档位连线原值表</h1><p>已保存 {session?"v"+session.item.version:"待核对"} · 原连线关系及来源不随编辑变更。</p></div>
        <button type="button" className={styles.iconBtn} disabled={busy||dirty||Boolean(pending)} onClick={discardAndRead}>重新读回</button>
      </header>
      {issue&&<p role="alert" className={styles.error}>{issue}</p>}
      <p role="status">{busy?"核对中…":report||(!session&&!issue?"正在核对原工作库…":"")}</p>
      {pending&&<section aria-label="待核对的档位连线保存">
        <p>本次提交的结果尚未确认。仅重新读取精确版本和回执，不再次发送写入。</p>
        <div className={paint.actions}>
          <button type="button" id="studio-linked-verify" className={styles.presetApplyBtn} disabled={busy} onClick={()=>void verify()}>核对本次保存</button>
          <button type="button" className={styles.iconBtn} disabled={busy} onClick={discardAndRead}>放弃待核草稿并重新读回</button>
        </div>
      </section>}
      {session&&<>
        <div className={paint.actions}>
          <button id="studio-linked-edit" type="button" className={styles.presetApplyBtn} disabled={busy||editing||Boolean(pending)} onClick={()=>setEditing(true)}>编辑原值</button>
          <button id="studio-linked-undo" type="button" className={styles.iconBtn} disabled={busy||dirty||Boolean(pending)||!session.undo.length}
            onClick={()=>void save(session.undo.at(-1)!,"undo")}>撤销上次保存</button>
            {prepareReverse&&<StudioLinkedGalleryCopyControl library={library} base={session.item} prepare={prepareReverse}
              disabled={busy||editing||dirty||Boolean(pending)} matches={base=>validScope()&&live.current?.item===base&&!active.current&&!pendingRef.current}/>}
        </div>
        {editing&&<div inert={Boolean(pending)}>
          <StudioLinkedMatrixEditor key={session.item.version} initial={session.document} revision={session.item.version}
            onSave={wire=>save(wire,"edit")} onClose={()=>{setEditing(false);setDirty(false);}} onDraftChange={setDirty}/>
        </div>}
        <section aria-label="已保存的档位连线和导出">
          <div className={paint.actions}>
            <button id="studio-linked-export-private" type="button" className={styles.iconBtn} disabled={busy||dirty||Boolean(pending)} onClick={()=>void exportSaved("private")}>完整私有原值 JSON</button>
            <button id="studio-linked-export-public" type="button" className={styles.iconBtn} disabled={busy||dirty||Boolean(pending)} onClick={()=>void exportSaved("public")}>普通原生连线 JSON</button>
            <button id="studio-linked-export-png" type="button" className={styles.iconBtn} disabled={busy||dirty||Boolean(pending)} onClick={()=>void exportSaved("png")}>导出 PNG</button>
          </div>
          <p>普通连线 JSON 不包含私有来源绑定，不能用它恢复原编辑作品。</p>
          <StudioLinkedFigure ref={card} document={session.document}/>
        </section>
      </>}
    </div>
  </WorkspaceMain>;
}
