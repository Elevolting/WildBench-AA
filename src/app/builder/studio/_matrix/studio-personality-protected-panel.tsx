"use client";

import type { WorkAttempt } from "../../work-attempt";
import { useEffect, useMemo, useRef, useState } from "react";
import { readPersonalityRawMatrixWork, type PersonalityRawMatrixWork } from "../../../../shared/charts/personality-raw-matrix-work";
import type { Item } from "../../../../shared/work-items";
import { WorkspaceHeader, WorkspaceMain } from "../../workspace-header";
import { joinedHeaders } from "../../work-session-headers";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { downloadJson } from "../../download-json";
import { exportChartPng } from "../../chart-library/export-chart-png";
import { preparePersonalityEditorInputs, readPersonalityRawEditorModel, type PersonalityRawCell } from "../../personality-raw-matrix-browser-model";
import { ProtectedMatrixSaveUnconfirmed } from "./studio-protected-matrix-transport";
import { personalityEditOperation, prepareStudioPersonalitySave, prepareStudioPersonalityUndo, readStudioPersonalityItem } from "./studio-personality-matrix-work";
import { personalityStudioDownload, StudioPersonalityFigure } from "./studio-personality-view";
import baseStyles from "../../builder.module.css";
import fieldStyles from "../../editor-fields.module.css";
import paint from "./studio-timeline-protected-panel.module.css";
import narrow from "./studio-raw-metric-protected-panel.module.css";

const text=(error:unknown)=>error instanceof Error?error.message:String(error);
const printed=(raw:number|null)=>raw===null?"—（缺测）":String(raw);
const role=(code:"first"|"second"|"fingerprint"|null)=>code==="first"?" · Elo 左侧 A":code==="second"?" · Elo 右侧 B":
  code==="fingerprint"?" · 指纹模型":"";
const names={"personality-tree":"人格聚类原值","personality-ranking":"人格排名原值","fingerprint":"人格指纹原值","trait-elo":"特质 Elo 原值"} as const;

export function PersonalityRawCellEditor({wire,busy,onDirty,onSave,onClose}:{
  wire:string;busy:boolean;onDirty:(dirty:boolean)=>void;onSave:(wire:string)=>Promise<void>;onClose:()=>void;
}){
  const model=useMemo(()=>readPersonalityRawEditorModel(wire),[wire]);
  const [pick,setPick]=useState(()=>model.pool.find(row=>row.viewRole==="first"||row.viewRole==="fingerprint")?.sourceOrdinal??1);
  const [changes,setChanges]=useState<ReadonlyMap<string,PersonalityRawCell>>(new Map()),[issue,setIssue]=useState("");
  const row=model.pool.find(r=>r.sourceOrdinal===pick)!;
  const dirty=changes.size>0;
  useEffect(()=>{onDirty(dirty);},[dirty,onDirty]);
  const key=(columnId:string)=>JSON.stringify([row.id,columnId]);
  function update(columnId:string,baseline:number|null,input:PersonalityRawCell["input"]){
    setIssue("");
    setChanges(previous=>{
      const updated=new Map(previous),index=key(columnId);
      if((baseline===null&&input.kind==="missing")||(baseline!==null&&input.kind==="number"&&input.text===String(baseline)))updated.delete(index);
      else updated.set(index,{rowId:row.id,columnId,input});
      return updated;
    });
  }
  function save(){
    if(busy||!dirty)return;
    const result=preparePersonalityEditorInputs(wire,[...changes.values()]);
    if(result.kind==="invalid"){setIssue(result.message);return;}
    if(result.kind==="unchanged"){setChanges(new Map());setIssue("原值没有变化，未保存。");return;}
    void onSave(result.wire);
  }
  return <section className={fieldStyles.editorSection} aria-label="编辑人格原值" data-export-exclude="true">
    <h2>编辑人格原始特质</h2>
    <p>按原登记单位改数字，或明确选缺测。原输入池、权重与指纹/Elo 角色不能在此改绑；只读派生图随已保存原值计算。</p>
    <label className={fieldStyles.field}>原记录
      <select value={pick} disabled={busy} onChange={event=>setPick(Number(event.currentTarget.value))}>
        {model.pool.map(r=><option key={r.id} value={r.sourceOrdinal}>第 {r.sourceOrdinal} 条 · {r.name} · {r.provider} · {r.group}{role(r.viewRole)}</option>)}
      </select>
    </label>
    <fieldset className={paint.fields} disabled={busy} style={{minWidth:0}}>
      <legend>第 {row.sourceOrdinal} 条 · {row.name} · {row.provider}{role(row.viewRole)}</legend>
      {model.traits.map(({id,axis},i)=>{
        const baseline=row.raw[i],label="第 "+row.sourceOrdinal+" 条 · "+axis.label;
        const input=changes.get(key(id))?.input??(baseline===null?{kind:"missing" as const}:{kind:"number" as const,text:String(baseline)});
        return <div key={id} className={paint.record}>
          <p style={{overflowWrap:"anywhere"}}>{axis.label} · {axis.unit??"单位未登记"} · 原值 {printed(baseline)}
            {model.kind==="personality-ranking"?" · "+(model.rawRankingWeights===undefined?"原稿未登记权重":"原权重 "+model.rawRankingWeights[i]):""}</p>
          <label className={fieldStyles.field}>{label}状态
            <select value={input.kind} onChange={event=>update(id,baseline,event.currentTarget.value==="missing"?{kind:"missing"}:
              {kind:"number",text:baseline===null?"":String(baseline)})}>
              <option value="number">数值</option><option value="missing">缺测</option>
            </select>
          </label>
          {input.kind==="number"&&<label className={fieldStyles.field}>{label}原值
            <input type="text" inputMode="decimal" value={input.text} onChange={event=>update(id,baseline,{kind:"number",text:event.currentTarget.value})}/>
          </label>}
        </div>;
      })}
    </fieldset>
    {!!issue&&<p role="alert">{issue}</p>}
    <div className={paint.actions}>
      <button type="button" className={baseStyles.iconBtn} disabled={busy} onClick={onClose}>取消编辑</button>
      <button type="button" id="studio-personality-save" className={baseStyles.presetApplyBtn} disabled={busy||!dirty} onClick={save}>保存原值</button>
    </div>
  </section>;
}

type Session={item:Item;document:PersonalityRawMatrixWork;undo:Item[]};
type Pending={base:Session;wire:string;mode:"edit"|"undo";attempt:WorkAttempt<Item>};
export interface StudioPersonalityPanelProps{library:string;id:string}

function Work({library,id}:StudioPersonalityPanelProps){
  const [session,setSession]=useState<Session>(),live=useRef<Session|undefined>(undefined);
  const [hold,setHold]=useState<Pending>(),held=useRef<Pending|undefined>(undefined);
  const [reload,setReload]=useState(0),[editing,setEditing]=useState(false),[dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false),[issue,setIssue]=useState(""),[notice,setNotice]=useState("");
  const alive=useRef(false),active=useRef(false),card=useRef<HTMLElement>(null);
  const here=()=>alive.current&&joinedHeaders()["X-WildBench-Library"]===library;
  useUnsavedWarning(busy||dirty||Boolean(hold));
  useEffect(()=>{
    let running=true;alive.current=true;
    const current=()=>running&&joinedHeaders()["X-WildBench-Library"]===library;
    void readStudioPersonalityItem(library,id,current).then(item=>{
      if(current()){
        const next={item,document:readPersonalityRawMatrixWork(item.body.document),undo:[]};
        live.current=next;setSession(next);
      }
    }).catch(error=>{if(running)setIssue(text(error));});
    return()=>{running=false;alive.current=false;live.current=undefined;};
  },[id,library,reload]);

  function release(){held.current=undefined;setHold(undefined);}
  function accept({base,wire,mode}:Pending,item:Item){
    if(!here()||live.current!==base)return;
    if(item.id!==id||item.body.id!==id||item.body.kind!=="matrix"||item.version!==base.item.version+1||item.body.document!==wire) {
      throw new ProtectedMatrixSaveUnconfirmed("回执不符，保留草稿，只核对本次操作。");
    }
    const next={item,document:readPersonalityRawMatrixWork(wire),
      undo:mode==="undo"?base.undo.slice(0,-1):[...base.undo,base.item]};
    live.current=next;setSession(next);release();setEditing(false);setDirty(false);
    setNotice((mode==="undo"?"已恢复原历史版本":"已保存原值")+" · v"+item.version);
  }

  async function save(wire:string,mode:Pending["mode"]){
    const base=live.current;
    if(!base||!here()||active.current||held.current)return;
    const current=()=>here()&&live.current===base;
    active.current=true;setBusy(true);setIssue("");setNotice("");
    let pending:Pending|undefined;
    try{
      let attempt:WorkAttempt<Item>;
      if(mode==="undo"){
        const historical=base.undo.at(-1);
        if(!historical||historical.body.document!==wire)throw new Error("未选择本作品的真实历史。");
        attempt=await prepareStudioPersonalityUndo(library,base.item,historical,current);
      }else{
        const operationId=await personalityEditOperation(library,base.item,wire,current);
        attempt=prepareStudioPersonalitySave(library,base.item,wire,operationId,current);
      }
      if(!current())return;
      pending={base,wire,mode,attempt};
      accept(pending,await attempt.commit());
    }catch(error){
      if(current()){
        setIssue(text(error));
        if(pending&&error instanceof ProtectedMatrixSaveUnconfirmed){held.current=pending;setHold(pending);}
      }
    }finally{active.current=false;if(here())setBusy(false);}
  }
  async function verify(){
    const pending=held.current;
    if(!pending||active.current||live.current!==pending.base||!here())return;
    active.current=true;setBusy(true);setIssue("");
    try{accept(pending,await pending.attempt.verify());}
    catch(error){if(here())setIssue(text(error));}
    finally{active.current=false;if(here())setBusy(false);}
  }
  function readAgain(){
    if(active.current||!here())return;
    release();live.current=undefined;setSession(undefined);setEditing(false);setDirty(false);
    setIssue("");setNotice("");setReload(previous=>previous+1);
  }

  async function download(kind:"private"|"public"|"png"){
    const base=live.current;
    if(!base||active.current||editing||dirty||held.current||!here())return;
    const current=()=>here()&&live.current===base;
    const check=async()=>{
      const head=await readStudioPersonalityItem(library,id,current);
      if(!current()||head.id!==id||head.version!==base.item.version||head.body.document!==base.item.body.document){
        throw new Error("活动原值已变化或原库已切换。");
      }
    };
    active.current=true;setBusy(true);setIssue("");
    try{
      await check();
      if(kind==="png"){
        if(!card.current)throw new Error("已保存的派生图未显示。");
        await exportChartPng(card.current,"wildbench-"+base.document.draft.spec.kind+"-v"+base.item.version+"-derived.png","#ffffff",check);
      }else{
        const file=personalityStudioDownload(base.item.body.document,base.item.version,kind);
        downloadJson(file.text,file.fileName);
      }
      if(current())setNotice("已导出核实的 v"+base.item.version);
    }catch(error){if(current())setIssue(text(error));}
    finally{active.current=false;if(here())setBusy(false);}
  }

  const kind=session?.document.draft.spec.kind as keyof typeof names|undefined;
  return <WorkspaceMain className={baseStyles.workspace+" "+paint.workspace}>
    <WorkspaceHeader current="studio" guardStudioExit actions={null} showWorkVersion={false}
      hasUnsavedChangesAction={()=>dirty||active.current||Boolean(held.current)} commandBusyAction={()=>active.current}/>
    <div className={paint.page+" "+narrow.page} id="studio-personality-protected" data-id={session?.item.id}
      data-version={session?.item.version} aria-busy={busy}>
      <header className={paint.panelHead}>
        <div><h1>{kind?names[kind]:"人格原值作品"}</h1>
          <p>活动版本：{session?"v"+session.item.version:"待核对"}；原值可编辑，权重与派生图只读。</p></div>
        <button type="button" className={baseStyles.iconBtn} disabled={busy||dirty||Boolean(hold)} onClick={readAgain}>重新读回</button>
      </header>
      {!!issue&&<p role="alert">{issue}</p>}
      <p role="status">{busy?"核对中…":notice||(!session&&!issue?"正在核对原工作库…":"")}</p>
      {hold&&<div className={paint.actions} aria-label="未确认的人格操作">
        <p>只读取本次回执与活动版本，不再次写入。</p>
        <button type="button" id="studio-personality-verify" className={baseStyles.presetApplyBtn} disabled={busy} onClick={()=>void verify()}>只读核对本次操作</button>
        <button type="button" className={baseStyles.iconBtn} disabled={busy} onClick={readAgain}>放弃待核输入并重新读回</button>
      </div>}
      {session&&<>
        <div className={paint.actions}>
          <button type="button" id="studio-personality-edit" className={baseStyles.presetApplyBtn} disabled={busy||editing||Boolean(hold)}
            onClick={()=>setEditing(true)}>编辑原值</button>
          <button type="button" id="studio-personality-undo" className={baseStyles.iconBtn}
            disabled={busy||dirty||editing||Boolean(hold)||!session.undo.length}
            onClick={()=>void save(session.undo.at(-1)!.body.document,"undo")}>撤销本会话上次保存</button>
        </div>
        {editing&&<div inert={Boolean(hold)}><PersonalityRawCellEditor key={session.item.version} wire={session.item.body.document}
          busy={busy} onDirty={setDirty} onSave={wire=>save(wire,"edit")} onClose={()=>{setEditing(false);setDirty(false);}}/></div>}
        <section aria-label="已保存派生图与下载">
          <div className={paint.actions}>
            <button type="button" id="studio-personality-export-private" className={baseStyles.iconBtn} disabled={busy||editing||dirty||Boolean(hold)}
              onClick={()=>void download("private")}>完整私有人格原值 JSON</button>
            <button type="button" id="studio-personality-export-public" className={baseStyles.iconBtn} disabled={busy||editing||dirty||Boolean(hold)}
              onClick={()=>void download("public")}>普通原生图表 JSON</button>
            <button type="button" id="studio-personality-export-png" className={baseStyles.iconBtn} disabled={busy||editing||dirty||Boolean(hold)}
              onClick={()=>void download("png")}>成品派生图 PNG</button>
          </div>
          <p>私有 JSON 含完整原值和原模型绑定，勿公开。普通 JSON 保留原始数据，但不含指纹或 Elo 选择；PNG 是派生结果，二者都不是私有恢复文件。</p>
          <StudioPersonalityFigure ref={card} document={session.document}/>
        </section>
      </>}
    </div>
  </WorkspaceMain>;
}

export function StudioPersonalityProtectedPanel(props:StudioPersonalityPanelProps){
  return <Work key={JSON.stringify([props.library,props.id])} {...props}/>;
}
