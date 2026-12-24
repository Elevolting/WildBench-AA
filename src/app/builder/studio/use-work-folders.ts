import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { apiPrefix } from "../../../shared/import-api";
import type { WorkSummary } from "../../../shared/work-library";
import { folderName, readFolderIndex, readFolderCreate, readFolderMove, workFoldersRoute, type FolderCreate, type FolderMove } from "../../../shared/work-folders";
import { joinedHeaders, workDestinationEpoch } from "../work-session-headers";
import type { FolderIndex } from "./work-folders-panel";

class FolderHttpFailure extends Error {
  constructor(readonly status:number){super(status===409?"版本或目录已变化，请先只读核对。":"本次目录操作未获确认。");}
}
async function call(library:string,path:string,body?:object,signal?:AbortSignal) {
  const headers=joinedHeaders();
  if(headers["X-WildBench-Library"]!==library)throw new Error("工作库已切换。");
  const timeout=AbortSignal.timeout(10000);
  // Never auto-retry a write. Any unknown outcome retains the exact intent.
  const response=await fetch(apiPrefix+workFoldersRoute+path,{
    method:body?"POST":"GET",headers:{...headers,...(body?{"Content-Type":"application/json"}:{})},cache:"no-store",
    ...(body?{body:JSON.stringify(body)}:{}),signal:signal?AbortSignal.any([signal,timeout]):timeout,redirect:"error",
  });
  if(!response.ok)throw new FolderHttpFailure(response.status);
  const data=await response.json();
  if(joinedHeaders()["X-WildBench-Library"]!==library||data?.library!==library)throw new Error("工作库或回执身份不一致。");
  return data;
}
type Pending = {kind:"create";request:FolderCreate}|{kind:"move";request:FolderMove};
const pendingMemory=new Map<string,Pending>();
const key=(library:string)=>"wildbench.folder-intent.v1:"+library;
type Receipt = Pending | {kind:"damaged"};
type Cache = {pending?:Receipt;warning?:string};
const unavailable="浏览器暂存不可用。离开本页前请核对目录操作。";
function pendingRead(library:string):Cache {
  const cached=pendingMemory.get(library);
  if(cached)return {pending:cached};
  let raw:string|null;
  try{raw=sessionStorage.getItem(key(library));}
  catch{return {warning:unavailable};}
  if(raw===null)return {};
  try{
    const value=JSON.parse(raw);
    if(value?.kind==="create")return {pending:{kind:"create",request:readFolderCreate(value.request)}};
    if(value?.kind==="move")return {pending:{kind:"move",request:readFolderMove(value.request)}};
  }catch(error){
    if(!(error instanceof SyntaxError || (error instanceof Error && error.message==="INVALID")))throw error;
  }
  return {pending:{kind:"damaged"}};
}
function pendingWrite(library:string,pending:Pending|undefined):Cache {
  if(pending)pendingMemory.set(library,pending);else pendingMemory.delete(library);
  try{
    if(pending)sessionStorage.setItem(key(library),JSON.stringify(pending));
    else sessionStorage.removeItem(key(library));
    return {pending};
  }catch{return {pending,warning:unavailable};}
}
type Captured={library:string;works:WorkSummary[];epoch:number|undefined};
function matchIntent(next:FolderIndex,intent:Pending) {
  if(intent.kind==="create")return next.folders.some(f=>f.id===intent.request.folderId&&f.name===intent.request.name);
  const r=intent.request,a=next.placements.get(r.id);
  return !!a&&a.kind===r.kind&&a.baseVersion===r.baseVersion&&a.assignmentVersion===r.expectedAssignmentVersion+1&&a.folderId===r.folderId;
}
export function useWorkFolders(library:string,works:WorkSummary[]){
  const [record,setRecord]=useState<{capture:Captured;index?:FolderIndex}>();
  const [active,setActive]=useState<number>();
  const [feedback,setFeedback]=useState<{epoch:number;message:string}>();
  const [receipt,setReceipt]=useState<{epoch:number;cache:Cache}>();
  const requestId=useRef(0),operation=useRef<symbol|null>(null);
  const epoch=workDestinationEpoch(library);
  const capture=useMemo<Captured>(()=>({library,works,epoch}),[library,works,epoch]);
  const busy=epoch!==undefined&&active===epoch;
  const reason=feedback?.epoch===epoch?feedback?.message:"";
  const cache=receipt?.epoch===epoch?receipt?.cache:undefined;
  const pending=cache?.pending;
  function setReason(message:string){if(epoch!==undefined)setFeedback({epoch,message});}
  const live=useRef<Captured|null>(null);
  // A speculative render is not permission to redirect a previously-rendered
  // button to a new library. Bind the current view only after commit; leaving
  // and rejoining even an identical library invalidates an old visit.
  useLayoutEffect(()=>{live.current=capture;return ()=>{if(live.current===capture)live.current=null;};},[capture]);
  const index=record?.capture===capture?record.index:undefined;
  const current=useCallback((c:Captured)=>live.current===c&&c.epoch!==undefined&&workDestinationEpoch(c.library)===c.epoch,[]);
  const read=useCallback(async(captured:Captured,signal?:AbortSignal)=>{
    if(!current(captured))throw new Error("作品列表或工作库已变化。");
    const id=++requestId.current;
    const data=await call(captured.library,"/placements",undefined,signal);
    const next=readFolderIndex(data,captured.works,captured.library);
    if(!current(captured)||requestId.current!==id)throw new Error("目录读取期间作品列表已变化。");
    return next;
  },[current]);
  useEffect(()=>{
    const visit=capture.epoch;
    if(visit===undefined)return;
    const abort=new AbortController();
    void read(capture,abort.signal).then(index=>{
      if(abort.signal.aborted||!current(capture))return;
      setRecord({capture,index});
      setReceipt({epoch:visit,cache:pendingRead(capture.library)});
    },error=>{
      if(abort.signal.aborted||!current(capture))return;
      setRecord({capture});
      setFeedback({epoch:visit,message:error instanceof Error?error.message:"目录未核对。"});
    });
    return ()=>abort.abort();
  },[capture,read,current]);
  useLayoutEffect(()=>()=>{operation.current=null;},[library,epoch]);
  function begin(c:Captured){
    if(operation.current||!current(c))return;
    const token=Symbol();operation.current=token;setActive(c.epoch);return {c,token};
  }
  function relevant(op:{c:Captured;token:symbol}){return operation.current===op.token&&current(op.c);}
  function done(op:{c:Captured;token:symbol}){
    if(operation.current===op.token){operation.current=null;setActive(undefined);}
  }
  function persist(op:{c:Captured;token:symbol},intent:Pending|undefined){
    const next=pendingWrite(op.c.library,intent);
    if(relevant(op)&&op.c.epoch!==undefined)setReceipt({epoch:op.c.epoch,cache:next});
  }
  async function verify(){
    const op=begin(capture);if(!op)return;
    try{
      const next=await read(op.c),checked=pendingRead(op.c.library),saved=checked.pending;
      if(!relevant(op))return;
      setRecord({capture:op.c,index:next});
      if(epoch!==undefined)setReceipt({epoch,cache:checked});
      if(saved?.kind==="damaged")setReason("目录已核对，损坏的待核记录无法匹配。");
      else if(saved&&matchIntent(next,saved)){
        persist(op,undefined);setReason("已按原目录/作品标识及版本真实读回。");
      }else if(saved)setReason("尚未核准原操作。继续只读核对，或明确放弃此记录；不会自动重试。");
      else setReason("目录已核对。");
    }catch(e){if(relevant(op))setReason(e instanceof Error?e.message:"无法核对目录。");}
    finally{done(op);}
  }
  async function perform(op:{c:Captured;token:symbol},intent:Pending){
    persist(op,intent);setReason("已提交原参数，正只读核对，不会重复发送。");
    let definiteFailure=false;
    try{
      const r=intent.request;
      await call(op.c.library,intent.kind==="create"?"":"/works/"+(r as FolderMove).kind+"/"+encodeURIComponent((r as FolderMove).id),r);
    }catch(e){definiteFailure=e instanceof FolderHttpFailure&&e.status>=400&&e.status<500;}
    try{
      if(!relevant(op))return;
      const next=await read(op.c);if(!relevant(op))return;
      setRecord({capture:op.c,index:next});
      if(matchIntent(next,intent)){
        persist(op,undefined);setReason(intent.kind==="create"?"文件夹已创建并读回。":"已核对目录归属，作品内容版本不变。");
      }else if(definiteFailure){
        persist(op,undefined);setReason("服务拒绝此操作，且只读核对未见所请求变更。请重新选择。");
      }else setReason("暂不能确认原操作，已保留待核记录。不要重复创建或移动。");
    }catch{if(relevant(op))setReason("回执未能核对，请先只读核对原目录和作品版本。");}
    finally{done(op);}
  }
  async function create(raw:string){
    if(!current(capture)||!index||busy||pending||pendingRead(library).pending)return;
    let name:string;try{name=folderName(raw);}catch{setReason("目录名须为有效的 1–60 字符。");return;}
    const upgrade=index.schema<11;
    if(upgrade&&!window.confirm("首次新建目录将升级工作库格式至 11；旧软件可能不能读取。请先保留整库备份。确认升级并创建此目录？"))return;
    const op=begin(capture);if(!op)return;
    await perform(op,{kind:"create",request:{folderId:"folder-"+crypto.randomUUID(),name,expectedSchema:index.schema,confirmUpgrade:upgrade}});
  }
  async function move(target:WorkSummary,destination:string|null){
    if(!current(capture)||!index||busy||pending||pendingRead(library).pending||target.trashed)return;
    const before=index.placements.get(target.id);
    if(!before||before.kind!==target.kind||before.baseVersion!==target.version||before.folderId===destination||
      (destination!==null&&!index.folders.some(f=>f.id===destination)))return;
    const op=begin(capture);if(!op)return;
    await perform(op,{kind:"move",request:{id:before.id,kind:before.kind,baseVersion:before.baseVersion,expectedAssignmentVersion:before.assignmentVersion,folderId:destination}});
  }
  function abandon(){
    if(!current(capture)||busy||!pending||!window.confirm("仅放弃本浏览器对原操作的核对记录，不撤销已写入的目录；之后重新操作可能会冲突。确认放弃？")||!current(capture))return;
    const next=pendingWrite(library,undefined);
    if(epoch!==undefined)setReceipt({epoch,cache:next});
    setReason(next.warning?"未能清除浏览器中的待核记录。":"已放弃本地核对记录，未修改工作库。请先只读核对。");
  }
  const loading = epoch !== undefined && record?.capture !== capture;
  return {index,busy,loading,epoch,reason:[reason,cache?.warning].filter(Boolean).join(" "),pending,verify,create,move,abandon};
}
