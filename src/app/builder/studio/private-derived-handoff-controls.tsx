"use client";
import { readDocumentFile } from "../../../shared/document-text";
import {useCallback,useLayoutEffect,useRef,useState,type ReactNode,type RefObject} from "react";
import {derivedHandoffByteLimit} from "../../../shared/private-derived-handoff";
import type {WorkSummary} from "../../../shared/work-library";
import {downloadJson} from "../download-json";
import {isPrivateDerivedExportTarget,privateHandoffSession,type HandoffExportPlan,type HandoffImportPlan,type VerifiedHandoff} from "./private-derived-handoff-client";

const risk="仅含所选派生作品及其确切来源修订。两个作品的隐藏行、测次、成员端点和私人配置都可能随包交给接收者；这不是公开快照。";
const wrap={overflowWrap:"anywhere" as const};
const explain=(e:unknown)=>e instanceof Error?e.message.slice(0,220):"操作未完成，请重新核对。";
function Identity({children}:{children:ReactNode}){return <span style={wrap}>{children}</span>;}
function useLease(library:string,locked:boolean,node:RefObject<HTMLDivElement|null>){
  const epoch=useRef(0),blocked=useRef(locked),working=useRef(false),lifetime=useRef<AbortController|null>(null);
  const [busy,setBusy]=useState(false),[status,setStatus]=useState("");
  useLayoutEffect(()=>{blocked.current=locked;},[locked]);
  const invalidate=useCallback(()=>{lifetime.current?.abort();++epoch.current;},[]);
  const reset=useCallback(()=>{invalidate();working.current=false;setBusy(false);setStatus("");},[invalidate]);
  function visible(){const el=node.current,modal=el?.closest("dialog"),details=el?.closest("details")??el?.querySelector("details");return Boolean(el?.isConnected&&(!details||details.open)&&(!modal||modal.open)&&!blocked.current);}
  function session(){
    lifetime.current?.abort();const controller=new AbortController();lifetime.current=controller;const n=++epoch.current;
    return {n,api:privateHandoffSession(library,()=>n===epoch.current&&visible(),undefined,controller.signal)};
  }
  async function task(n:number,fn:()=>Promise<void>){
    if(n!==epoch.current||working.current||!visible())return;
    working.current=true;setBusy(true);setStatus("");
    try{await fn();}catch(e){if(n===epoch.current&&visible())setStatus(explain(e));}
    finally{if(n===epoch.current){working.current=false;setBusy(false);}}
  }
  useLayoutEffect(()=>{
    const modal=node.current?.closest("dialog"),closed=()=>{reset();const details=node.current?.closest("details")??node.current?.querySelector("details");if(details)details.open=false;};modal?.addEventListener("close",closed);
    return ()=>{invalidate();modal?.removeEventListener("close",closed);};
  },[library,node,invalidate,reset]);
  return {currentEpoch:()=>epoch.current,busy,status,setStatus,reset,session,task,visible};
}
function ExportHandoff({library,target,locked,selected}:{library:string;target:WorkSummary;locked:boolean;selected:()=>boolean}){
  const node=useRef<HTMLDivElement>(null),scope=useLease(library,locked,node),[version,setVersion]=useState(String(target.version)),[plan,setPlan]=useState<HandoffExportPlan>(),
    [agree,setAgree]=useState(false),permission=useRef(false);
  function clear(){scope.reset();permission.current=false;setAgree(false);setPlan(undefined);}
  async function preview(){if(!selected())return;clear();const n=Number(version),s=scope.session();
    if(!/^[1-9]\d*$/.test(version)||!Number.isSafeInteger(n)||n>target.version){scope.setStatus("请输入 1 到当前版本之间的已存版号。");return;}
    await scope.task(s.n,async()=>{const p=await s.api.preview(target,n);p.guard();if(!selected())return;setPlan(p);});
  }
  return <div ref={node}><h4>导出所选固定侧／增益作品</h4><p style={wrap}>{target.title} · {target.id} · 当前 v{target.version}</p>
    <label>交付的编辑版号 <input id="private-handoff-version" type="number" min={1} max={target.version} step={1} value={version}
      onChange={e=>{clear();setVersion(e.currentTarget.value);}} /></label>
    <button type="button" id="private-handoff-preview" disabled={scope.busy} onClick={()=>void preview()}>只预览交接范围</button>
    {plan&&<><p style={wrap}>派生作品 {plan.info.id}：创建版 v1、交付版 v{plan.info.version}。来源{plan.info.source.kind==="ranking"?"单榜":"矩阵"} {plan.info.source.id} v{plan.info.source.version}；原库 {plan.info.source.library}。文件 {plan.info.bytes} B。</p>
      <label><input type="checkbox" id="private-handoff-export-consent" disabled={scope.busy} checked={agree} onChange={e=>{permission.current=e.currentTarget.checked;setAgree(permission.current);}}/>
        我允许将这两件作品的私有内容写入离线文件。</label>
      <button type="button" id="private-handoff-export" disabled={!agree||scope.busy} onClick={()=>{
        if(!permission.current||!selected())return;const n=scope.currentEpoch();
        void scope.task(n,async()=>{plan.guard();const archive=await plan.download(true);plan.guard();
          if(!permission.current||!selected())return;downloadJson(archive,"private-derived-handoff-v"+plan.info.version+".json");
          clear();scope.setStatus("已下载私有交接包。未发送给他人，也未修改作品。");});
      }}>确认并下载私有文件</button></>}
    {scope.status&&<p role="status">{scope.status}</p>}
  </div>;
}
export function PrivateDerivedHandoffControls({library,target,locked,selected,created,open}:{library:string;target?:WorkSummary;locked:boolean;
  selected:(target:WorkSummary)=>boolean;created:(id:string,active:()=>boolean)=>Promise<void>;
  open:(target:WorkSummary,active:()=>boolean)=>Promise<string>}){
  const node=useRef<HTMLDivElement>(null),scope=useLease(library,locked,node),fileInput=useRef<HTMLInputElement>(null),[plan,setPlan]=useState<HandoffImportPlan>(),
    [ready,setReady]=useState<VerifiedHandoff>(),[pending,setPending]=useState(false),[expanded,setExpanded]=useState(false),[agree,setAgree]=useState(false),permission=useRef(false);
  function clear(){scope.reset();permission.current=false;setAgree(false);setPlan(undefined);setReady(undefined);setPending(false);}
  function cancel(){clear();if(fileInput.current)fileInput.current.value="";}
  async function pick(file?:File){
    if(!file)return;clear();const s=scope.session();
    await scope.task(s.n,async()=>{s.api.guard();
      if(file.size<1||file.size>derivedHandoffByteLimit)throw new Error("请选择不超过 8 MiB 的非空专用交接包。");
      const text=await readDocumentFile(file);s.api.guard();const next=await s.api.inspect(text);next.guard();
      setPending(next.pending());setPlan(next);
    });
  }
  function submit(recheck:boolean){if(!plan||(!recheck&&!permission.current))return;const n=scope.currentEpoch();
    void scope.task(n,async()=>{
      plan.guard();try{
        const receipt=recheck?await plan.recheck():await plan.confirm(true);plan.guard();setReady(receipt);permission.current=false;setAgree(false);
        await created(receipt.id,()=>{try{plan.guard();return true;}catch{return false;}});
        plan.guard();scope.setStatus("已核对目标库中的独立副本。原来源仅作只读档案，未重绑或覆盖。");
      }finally{if(n===scope.currentEpoch()&&scope.visible()){try{setPending(plan.pending());}catch{/* Discard the old scope. */}}}
    });
  }
  return <div ref={node}><details onToggle={e=>{setExpanded(e.currentTarget.open);if(!e.currentTarget.open)cancel();}}>
    <summary>固定侧／增益作品：单件私有离线交接</summary><p>{risk} 交接给他人前请确认有权分享；不会连接或修改原库。</p>
    {expanded&&isPrivateDerivedExportTarget(target)?<ExportHandoff key={JSON.stringify([library,target.id,target.version])} library={library} target={target} locked={locked} selected={()=>selected(target)}/>:
      <p>要导出，请先在目录选中原库的固定侧或增益作品；接收的交接副本不再次导出为来源。</p>}
    <h4>导入到当前工作库</h4><label>选择私有交接文件（上限 8 MiB）<input id="private-handoff-file" type="file" accept=".json,application/json" ref={fileInput}
      onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";void pick(file);}}/></label>
    {plan&&<><p style={wrap}>接收库 {library}；原库 {plan.info.source.library}；来源{plan.info.source.kind==="ranking"?"单榜":"矩阵"} {plan.info.source.id} v{plan.info.source.version}；
      {plan.info.kind}作品 {plan.info.current.id}（创建 v1、交付 v{plan.info.current.version}）。{plan.info.bytes} B。</p>
      <p>已按所附修订重算创建版。这只证明作者提供的档案自洽，不是独立核验或新测量。创建的是独立作品，不导入原库目录。</p>
      {!pending&&!ready&&<><label><input type="checkbox" id="private-handoff-import-consent" disabled={scope.busy} checked={agree}
        onChange={e=>{permission.current=e.currentTarget.checked;setAgree(permission.current);}}/>我已核对接收库和以上两件作品，允许创建这个私有副本。</label>
        <button type="button" id="private-handoff-import" disabled={!agree||scope.busy} onClick={()=>submit(false)}>确认创建独立副本</button></>}
      {pending&&<button type="button" id="private-handoff-recheck" disabled={scope.busy} onClick={()=>submit(true)}>只读核对同一目标，不重建</button>}
      {ready&&<><p><Identity>已核对 {ready.id} v{ready.version}</Identity></p>
        <button type="button" id="private-handoff-open" disabled={scope.busy||target?.id!==ready.id||target.version!==ready.version} onClick={()=>{
          if(!target||!selected(target)||target.id!==ready.id||target.version!==ready.version)return;const n=scope.currentEpoch();
          void scope.task(n,async()=>{plan.guard();const msg=await open(target,()=>{try{plan.guard();return selected(target);}catch{return false;}});plan.guard();scope.setStatus(msg);});
        }}>在 Studio 打开这个独立副本</button></>}
    </>}
    {(scope.busy||plan)&&<button type="button" id="private-handoff-cancel" onClick={cancel}>取消当前操作（不撤回已提交的创建）</button>}
    {scope.status&&<p role="status">{scope.status}</p>}
  </details></div>;
}
