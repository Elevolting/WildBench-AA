import {apiPrefix} from "../../../shared/import-api";
import {sameDocumentValue} from "../../../shared/document-json";
import {readMatrixFile,serializeMatrixFile} from "../../../shared/matrix-document";
import {derivedHandoffByteLimit,readPrivateDerivedHandoff} from "../../../shared/private-derived-handoff";
import type {FixedPin} from "../../../shared/participant-fixed-side";
import {itemsRoute,normalizeDocument} from "../../../shared/work-items";
import {validId,type WorkSummary} from "../../../shared/work-library";
import {storageDigest} from "../storage-receipts";
import {joinedHeaders,pinWorkDestination,watchJoinedRead} from "../work-session-headers";
import {stagePayload} from "./stage-upload";

const hex=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const rev=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=1;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const changed=()=>new Error("工作库、所选版本或交接操作已改变。请重新核对。");
const mismatch=()=>new Error("交接回执与已确认的两件作品、版次或摘要不一致。");
const unknown=()=>new Error("尚未确认写入。请保持同一目标库，使用同一交接文件只读核对；不会再次发送创建。");
const root=apiPrefix+itemsRoute;
export interface PrivateHandoffIO {
  digest:(text:string)=>Promise<string>;fetch:(url:string,init:RequestInit)=>Promise<Response>;
  stage:(text:string,signal:AbortSignal)=>Promise<string>;nonce:()=>string;
  marker:(key:string)=>string|null;mark:(key:string,nonce:string)=>void;
  lock:<T>(key:string,body:()=>Promise<T>)=>Promise<T>;
}
export const privateHandoffBrowserIO:PrivateHandoffIO={
  async digest(s){const h=await storageDigest(s);if(!hex(h))throw mismatch();return h;},
  fetch:(url,init)=>fetch(url,init),stage:(text,signal)=>stagePayload(text,{signal,report:()=>{}}),
  nonce:()=>crypto.randomUUID().replaceAll("-",""),marker:key=>localStorage.getItem(key),mark:(key,n)=>localStorage.setItem(key,n),
  async lock(key,act){
    if(!navigator.locks)throw new Error("此浏览器不能锁定本次确认，未发送创建。");
    return navigator.locks.request(key,{ifAvailable:true},guard=>{if(!guard)throw new Error("另一标签正在核对此包；未重复创建。");return act();});
  },
};
export function isPrivateDerivedExportTarget(row:WorkSummary|undefined):row is WorkSummary{
  return !!row&&row.kind==="matrix"&&!row.trashed&&rev(row.version)&&/^(?:fixed|gain)-[a-f0-9]{64}$/.test(row.id);
}
export interface HandoffPreview {library:string;id:string;head:number;version:number;source:FixedPin;bytes:number;archiveSha256:string}
export interface VerifiedHandoff {id:string;version:number}
function sourcePin(v:unknown):FixedPin{
  if(!obj(v)||!validId(v.library)||!validId(v.id)||(v.kind!=="ranking"&&v.kind!=="matrix")||!rev(v.version))throw mismatch();
  return {library:v.library,id:v.id,kind:v.kind,version:v.version};
}
export function privateHandoffSession(library:string,live:()=>boolean,io:PrivateHandoffIO=privateHandoffBrowserIO,lifetime?:AbortSignal){
  const owner=pinWorkDestination(library);
  const guard=()=>{lifetime?.throwIfAborted();if(!validId(library)||!owner()||!live())throw changed();};
  function request(path:string,method:"GET"|"POST",text?:string,signal?:AbortSignal){
    guard();return io.fetch(root+path,{method,headers:{...joinedHeaders(),...(text===undefined?{}:{"Content-Type":"application/json"})},
      cache:"no-store",signal:AbortSignal.any([AbortSignal.timeout(20000),...(signal?[signal]:[]),...(lifetime?[lifetime]:[])]),...(text===undefined?{}:{body:text})});
  }
  async function decode(r:Response){guard();if(!r.ok)throw new Error(r.status===409?"来源或库版本已变化；请重新预览。":"未取得这项私有交接的有效回执。");
    const v:unknown=await r.json();guard();if(!obj(v))throw mismatch();return v;}
  async function preview(target:WorkSummary,version:number){
    if(!isPrivateDerivedExportTarget(target)||!rev(version)||version>target.version)throw changed();
    const {id,version:head}=target,path="/"+id+"/private-handoff-";
    const r=await decode(await request(path+"preview","POST",JSON.stringify({head,version})));
    const source=sourcePin(r.source);
    if(r.library!==library||r.id!==id||r.head!==head||r.version!==version||source.library!==library||source.id===id||
       !rev(r.bytes)||r.bytes>derivedHandoffByteLimit||!hex(r.archiveSha256)||typeof r.privateScope!=="string")throw mismatch();
    const info:HandoffPreview={library,id,head,version,source,bytes:r.bytes,archiveSha256:r.archiveSha256};
    async function download(confirmPrivate:true){
      if(confirmPrivate!==true)throw changed();
      const out=await decode(await request(path+"export","POST",JSON.stringify({head,version,archiveSha256:info.archiveSha256,confirmPrivate:true})));
      if(out.library!==library||out.id!==id||out.version!==version||typeof out.archive!=="string"||
         out.archive.length>derivedHandoffByteLimit||new TextEncoder().encode(out.archive).byteLength!==info.bytes)throw mismatch();
      const {file,canonical}=await readPrivateDerivedHandoff(out.archive,io.digest);guard();
      if(canonical!==out.archive||await io.digest(canonical)!==info.archiveSha256||file.created.id!==id||file.current.version!==version||
         !sameDocumentValue(sourcePin(file.sourceRevision),source))throw mismatch();
      guard();return canonical;
    }
    return {info,download,guard};
  }
  async function inspect(text:string){
    guard();const {file,canonical}=await readPrivateDerivedHandoff(text,io.digest);guard();
    const archiveSha256=await io.digest(canonical);guard();if(!hex(archiveSha256))throw mismatch();
    const key="wildbench.private-derived-handoff.v1:"+library+":"+archiveSha256;
    const edited=readMatrixFile(file.current.document);
    const info={source:sourcePin(file.sourceRevision),created:{id:file.created.id,version:file.created.version},
      current:{id:file.current.id,version:file.current.version},kind:edited.gainOrigin?"增益":"固定侧",bytes:new TextEncoder().encode(canonical).byteLength,archiveSha256};
    function marker(){const n=io.marker(key);if(n!==null&&!/^[0-9a-f]{32}$/.test(n))throw new Error("本地交接凭据不完整，不会分配第二个目标。");return n;}
    async function idFor(n:string){const sum=await io.digest(JSON.stringify(["private-derived-handoff",library,archiveSha256,n]));if(!hex(sum))throw mismatch();guard();return "handoff-"+sum;}
    function verified(raw:unknown,id:string,initial:boolean):VerifiedHandoff{
      if(!obj(raw)||raw.id!==id||!rev(raw.version)||(initial&&raw.version!==1)||!obj(raw.body)||raw.body.id!==id||
        raw.body.kind!=="matrix"||typeof raw.body.document!=="string")throw mismatch();
      const got=readMatrixFile(raw.body.document),p=got.privateHandoff;
      if(!p||p.library!==library||p.workId!==id||p.archive!==canonical||p.archiveSha256!==archiveSha256||
        !sameDocumentValue(got.gainOrigin,edited.gainOrigin)||!sameDocumentValue(got.fixedSideOrigin,edited.fixedSideOrigin))throw mismatch();
      if(raw.version===1&&raw.body.document!==normalizeDocument("matrix",serializeMatrixFile({...edited,privateHandoff:p})))throw mismatch();
      return {id,version:raw.version};
    }
    async function readTarget(id:string){
      let reply:Response;try{reply=await request("/"+id,"GET");}catch{guard();throw unknown();}
      guard();if(!reply.ok)throw unknown();
      const body:unknown=await reply.json();guard();return verified(body,id,false);
    }
    async function recheck(){
      guard();const n=marker();if(!n)throw new Error("此包在当前工作库尚未提交；没有可核对的创建。");return readTarget(await idFor(n));
    }
    async function confirm(confirmPrivate:true){
      guard();if(confirmPrivate!==true)throw changed();
      return io.lock(key,async()=>{
        guard();const previous=marker();if(previous)return readTarget(await idFor(previous));
        const nonce=io.nonce();if(!/^[0-9a-f]{32}$/.test(nonce))throw mismatch();
        const id=await idFor(nonce),controller=new AbortController(),release=watchJoinedRead(library,controller);
        try {
          const body=await io.stage(JSON.stringify({archive:canonical,archiveSha256,nonce,confirmPrivate:true}),lifetime?AbortSignal.any([controller.signal,lifetime]):controller.signal);
          guard();controller.signal.throwIfAborted();
          // The lock spans staging, marker and dispatch. No await from this durable write to the single POST.
          io.mark(key,nonce);if(marker()!==nonce)throw new Error("无法保留目标凭据，未发送创建。");guard();
          let reply:Response|undefined;
          try{reply=await request("/private-handoff/import","POST",body,controller.signal);}catch{/* May already be committed. */}
          guard();
          if(reply?.status===422||reply?.status===413)throw new Error("服务器明确拒绝本次交接文件（格式、范围或大小）；请修正或缩减文件后重新预览。保留本次目标凭据，不重复发送。");
          if(reply?.ok){
            try {const result:unknown=await reply.json();guard();if(obj(result)&&typeof result.replayed==="boolean")return verified(result.snapshot,id,true);}
            catch {guard();/* An incomplete reply cannot acknowledge a different work. */}
          }
          return readTarget(id);
        }finally{release();}
      });
    }
    return {info,guard,confirm,recheck,pending:()=>{guard();return marker()!==null;}};
  }
  return {guard,preview,inspect};
}
export type HandoffImportPlan=Awaited<ReturnType<ReturnType<typeof privateHandoffSession>["inspect"]>>;
export type HandoffExportPlan=Awaited<ReturnType<ReturnType<typeof privateHandoffSession>["preview"]>>;
