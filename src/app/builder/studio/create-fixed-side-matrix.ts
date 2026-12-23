import {benchmarkParticipantKey} from "../../../shared/benchmark-participant";
import {fixedCopyIntent,fixedCopyTokens,projectFixedCopy} from "../../../shared/participant-fixed-copy";
import {fixedMatrixSource,fixedRankingSource} from "../../../shared/participant-fixed-source";
import {readFixedChoice,writeFixedChoice,type FixedPin,type FixedSelection,type FixedSource} from "../../../shared/participant-fixed-side";
import {readMatrixFile,serializeMatrixFile} from "../../../shared/matrix-document";
import {readDataset} from "../../../shared/ranking";
import {apiPrefix} from "../../../shared/import-api";
import {itemsRoute,normalizeDocument,type Item} from "../../../shared/work-items";
import {workRoute,type WorkSnapshot,type WorkSummary} from "../../../shared/work-library";
import {storageDigest} from "../storage-receipts";
import {joinedHeaders,pinWorkDestination} from "../work-session-headers";
import {request,workClient} from "./work-client";
import {linkedAttempt} from "./_matrix/studio-linked-work";
import type {FixedTarget} from "./fixed-side-source-target";

export class FixedCreateUnconfirmed extends Error {}
export interface FixedCreateIO {
  digest:(v:string)=>Promise<string|null|undefined>;
  list:(kind:"ranking"|"matrix")=>Promise<WorkSummary[]>;
  source:(p:FixedPin)=>Promise<FixedSource>;
  read:(id:string)=>Promise<Item>;
  receipt:(id:string,op:string)=>Promise<boolean>;
  put:(id:string,payload:string,op:string,lastCheck:()=>void)=>Promise<unknown>;
  owner:(p:FixedPin)=>(()=>boolean);
  lock:<T>(key:string,run:()=>Promise<T>)=>Promise<T>;
  pending:(key:string)=>string|null;mark:(key:string,op:string)=>void;clear:(key:string,op:string)=>void;
}
export const fixedCreateBrowserIO:FixedCreateIO={
  digest:storageDigest, list:async kind=>(await request<{items:WorkSummary[]}>(kind==="ranking"?workRoute:itemsRoute)).items,
  async source(p){
    if(p.kind==="ranking"){const s=await request<WorkSnapshot>(workRoute+"/"+encodeURIComponent(p.id));
      if(s.id!==p.id||s.body.id!==p.id||s.version!==p.version)throw new Error("原榜单已变化。");
      return fixedRankingSource(readDataset(JSON.stringify(s.body.dataset)),p);}
    const s=await workClient.read(p.id);
    if(s.id!==p.id||s.body.id!==p.id||s.body.kind!=="matrix"||s.version!==p.version)throw new Error("原矩阵已变化。");
    return fixedMatrixSource(readMatrixFile(s.body.document),p);
  },
  read:workClient.read, async receipt(id,op){
    const r=await fetch(apiPrefix+itemsRoute+"/"+encodeURIComponent(id)+"/receipt",{headers:{...joinedHeaders(),"X-WildBench-Operation":op},cache:"no-store",signal:AbortSignal.timeout(8000)});
    if(!r.ok)return false;const b=await r.json();return b.version===1&&b.acceptedVersion===1;
  },put:(id,doc,operationId,verify)=>workClient.save({id,version:0,body:{id,kind:"matrix",document:doc}},doc,{operationId,verify,sendOnce:true}),
  owner:p=>pinWorkDestination(p.library),
  async lock(key,run){if(!navigator.locks)throw new Error("当前环境不能锁定单次新建，未发送。");
    return navigator.locks.request(key,{ifAvailable:true},lock=>{if(!lock)throw new Error("另一标签正在核对同一新建，未重复发送。");return run();});},
  pending:key=>localStorage.getItem(key),mark:(key,op)=>localStorage.setItem(key,op),clear:(key,op)=>{if(localStorage.getItem(key)===op)localStorage.removeItem(key);}
};
export async function prepareFixedMatrixCreate(target:FixedTarget,selection:FixedSelection,title:string,stillOpen:()=>boolean,io:FixedCreateIO=fixedCreateBrowserIO){
  const source=target.source,p=source.pin,owner=io.owner(p);
  const checkView=()=>{if(!owner()||!stillOpen())throw new Error("原工作库或此次对照已切换。");};
  const check=()=>{checkView();if(!target.current())throw new Error("原作品版本已变化，请重新核对。");};
  check();
  const choice=readFixedChoice(source,writeFixedChoice(source,selection)),plan=fixedCopyIntent(source,choice,title);
  const seed=await io.digest(plan.input);check();const {id,operationId}=fixedCopyTokens(seed??"");
  const marker="wildbench.fixed-side-new.v1:"+p.library+":"+id;
  async function document(data:FixedSource){
    const recipes=[...new Set(data.roster.map(r=>benchmarkParticipantKey(r.participant)))];
    const hashes=new Map(await Promise.all(recipes.map(async k=>{const h=await io.digest(k);if(!h)throw new Error("未能核对原配置。");return [k,h] as const;})));
    return normalizeDocument("matrix",serializeMatrixFile(projectFixedCopy(data,choice,title,seed!,hashes)));
  }
  const expected=await document(source);check();
  return preparePinnedAnalysisCreate({p,id,operationId,marker,expected,checkView,check,sourceDocument:async()=>{const original=await io.source(p);check();return document(original);}},io);
}
/** Shared by the two opt-in local analysis documents. Reconciliation never calls PUT. */
export function preparePinnedAnalysisCreate(plan:{p:FixedPin;id:string;operationId:string;marker:string;expected:string;checkView:()=>void;check:()=>void;sourceDocument:()=>Promise<string>},io:FixedCreateIO){
  const {p,id,operationId,marker,expected,checkView,check,sourceDocument}=plan;
  const active=(rows:WorkSummary[],id:string,kind:FixedPin["kind"],version:number)=>rows.some(r=>r.id===id&&r.kind===kind&&!r.trashed&&r.version===version)&&rows.filter(r=>r.id===id).length===1;
  const uncertain=()=>new FixedCreateUnconfirmed("尚未核实独立副本的 v1 回执。只读核对同一记录，不重复创建。");
  async function verify(){
    checkView();const before=await io.list("matrix");checkView();
    if(!active(before,id,"matrix",1))throw uncertain();
    const saved=await io.read(id);checkView();
    if(saved.id!==id||saved.body.id!==id||saved.body.kind!=="matrix"||saved.version!==1||saved.body.document!==expected||!await io.receipt(id,operationId))throw uncertain();
    checkView();const end=await io.list("matrix");checkView();if(!active(end,id,"matrix",1))throw uncertain();
    io.clear(marker,operationId);return {id,version:1 as const};
  }
  return {id,operationId,...linkedAttempt(()=>io.lock(marker,async()=>{
    check();const prior=io.pending(marker),works=await io.list("matrix");check();
    if(prior!==null||works.some(r=>r.id===id))return verify();
    if(!active(await io.list(p.kind),p.id,p.kind,p.version))throw new Error("来源已变动或回收；未创建。");check();
    if(await sourceDocument()!==expected)throw new Error("服务端同版原值与确认预览不符；未创建。");
    check();if(!active(await io.list(p.kind),p.id,p.kind,p.version))throw new Error("来源版本已变；未创建。");
    check();let sent=false;
    const guard=()=>{check();if(!sent){if(io.pending(marker)!==null)throw uncertain();io.mark(marker,operationId);sent=true;}};
    try{await io.put(id,expected,operationId,guard);}catch(e){if(!sent)throw e;}
    try{return await verify();}catch{throw uncertain();}
  }),verify)};
}
