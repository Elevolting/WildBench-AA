import { apiPrefix } from "../../../shared/import-api";
import { combinationRankingPublicationRoute, combinationMatrixPublicationRoute, readCombinationPublishRequest } from "../../../shared/combination-publication-route";
import { validId, type WorkSummary } from "../../../shared/work-library";
import { combinationRankingBody, recomputeCombinationRanking, type CombinationRankingPublication } from "../../../shared/participant-ranking-publication";
import { combinationMatrixBody, recomputeCombinationMatrix, type CombinationMatrixPublication } from "../../../shared/public-combination-matrix";
export type PublicCombinationSnapshot=CombinationRankingPublication|CombinationMatrixPublication;
export function combinationPublicBody(snapshot:PublicCombinationSnapshot){return snapshot.kind==="matrix"?combinationMatrixBody(snapshot):combinationRankingBody(snapshot);}
import { storageDigest } from "../storage-receipts";
import { joinedHeaders, pinWorkDestination } from "../work-session-headers";

const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const validVersion=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>0;
const validSchema=(x:unknown):x is number=>validVersion(x)&&x>=5&&x<=13;
const validDigest=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const validDate=(x:unknown):x is string=>typeof x==="string"&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const mismatch=()=>new Error("组合快照与当前工作库、作品、预检范围或版本不符，请重新读取。");
export class CombinationPublicationUnconfirmed extends Error {}
export interface CombinationPublicationPreview {library:string;schema:number;id:string;version:number;digest:string;includePublicSources:boolean;snapshot:PublicCombinationSnapshot}
export interface CombinationPublicationEntry {version:number;digest:string;publishedAt:string;edition:number}
export interface CombinationPublicationRecord extends CombinationPublicationEntry {library:string;schema:number;id:string;snapshot:PublicCombinationSnapshot;confirmation:{library:string;expectedDigest:string;expectedSchema:number;includePublicSources:boolean;confirmLocal:true;confirmUpgrade:boolean}}
export function combinationPublicationClient(library:string,target:WorkSummary,active:()=>boolean){
  const {id,version:head}=target,owner=pinWorkDestination(library),url=apiPrefix+(target.kind==="matrix"?combinationMatrixPublicationRoute:combinationRankingPublicationRoute)+"/"+encodeURIComponent(id);
  const pendingKey="wildbench.combination-publication.pending.v1:"+library+":"+id+":"+head;
  function guard(){const headers=joinedHeaders();if(!owner()||!active()||!validId(library)||!validId(id)||(target.kind!=="ranking"&&target.kind!=="matrix")||target.trashed||!validVersion(head))throw mismatch();return headers;}
  function envelope(raw:unknown){if(!object(raw)||raw.library!==library||raw.id!==id||!validSchema(raw.schema))throw mismatch();return raw;}
  async function verifySnapshot(raw:Record<string,unknown>){if(!validDigest(raw.digest))throw mismatch();const snapshot=target.kind==="matrix"?recomputeCombinationMatrix(raw.snapshot):recomputeCombinationRanking(raw.snapshot);
    if(snapshot.kind!==target.kind||await storageDigest(combinationPublicBody(snapshot))!==raw.digest)throw mismatch();guard();return snapshot;}
  async function get(path:string){const r=await fetch(url+path,{headers:guard(),cache:"no-store",signal:AbortSignal.timeout(10000)});guard();
    if(!r.ok)throw new Error(r.status===409?"工作库或源版本已改变，请刷新后再核对。":r.status===404?"尚未找到此组合快照记录。":"无法读取组合公开快照；无组合的普通作品请使用旧发布入口，私有派生作品请保留在原工作库。");
    const data=await r.json();guard();return envelope(data);}
  async function list(){const raw=await get("");if(!Array.isArray(raw.publications))throw mismatch();const entries=raw.publications.map((x:unknown):CombinationPublicationEntry=>{
    if(!object(x)||!validVersion(x.version)||x.version>head||!validDigest(x.digest)||!validDate(x.publishedAt)||!validVersion(x.edition))throw mismatch();
    return {version:x.version,digest:x.digest,publishedAt:x.publishedAt,edition:x.edition};});
    if(entries.some((e,i)=>e.edition!==entries.length-i||i>0&&entries[i-1].version<=e.version))throw mismatch();return entries;}
  async function preview(includePublicSources:boolean):Promise<CombinationPublicationPreview>{
    const raw=await get("/preview/"+head+(includePublicSources?"?sources=eligible":""));
    if(raw.version!==head||raw.includePublicSources!==includePublicSources)throw mismatch();
    const snapshot=await verifySnapshot(raw);if(snapshot.sourcePolicy!==(includePublicSources?"eligible-public-citations":"none"))throw mismatch();
    return {library,id,schema:raw.schema as number,version:head,digest:raw.digest as string,includePublicSources,snapshot};}
  async function read(version:number,entry?:CombinationPublicationEntry):Promise<CombinationPublicationRecord>{
    if(!validVersion(version)||version>head)throw mismatch();
    const expected=entry??(await list()).find(e=>e.version===version);if(!expected)throw mismatch();const raw=await get("/"+version);
    if(raw.schema!==13||raw.version!==version||!validDate(raw.publishedAt)||!validVersion(raw.edition)||expected.version!==version||expected.digest!==raw.digest||expected.edition!==raw.edition||expected.publishedAt!==raw.publishedAt)throw mismatch();
    const snapshot=await verifySnapshot(raw),c=raw.confirmation;
    if(!object(c)||!validId(c.library)||c.expectedDigest!==raw.digest||!validSchema(c.expectedSchema)||typeof c.includePublicSources!=="boolean"||c.confirmLocal!==true||c.confirmUpgrade!==(c.expectedSchema<13)||snapshot.sourcePolicy!==(c.includePublicSources?"eligible-public-citations":"none"))throw mismatch();
    const record={library,id,schema:13,version,digest:raw.digest as string,publishedAt:raw.publishedAt,edition:raw.edition,snapshot,
      confirmation:{library:c.library,expectedDigest:c.expectedDigest as string,expectedSchema:c.expectedSchema,includePublicSources:c.includePublicSources,confirmLocal:true as const,confirmUpgrade:c.confirmUpgrade as boolean}};
    if(version===head&&c.library===library){try{const marker=localStorage.getItem(pendingKey);if(marker===JSON.stringify([record.digest,c.expectedSchema,c.includePublicSources]))localStorage.removeItem(pendingKey);}catch{/* A valid read remains valid. */}}
    return record;
  }
  async function save(approved:CombinationPublicationPreview){
    guard();if(approved.library!==library||approved.id!==id||approved.version!==head||!validSchema(approved.schema)||!validDigest(approved.digest))throw mismatch();
    if(approved.snapshot.kind!==target.kind)throw mismatch();const canonical=combinationPublicBody(approved.snapshot);if(await storageDigest(canonical)!==approved.digest||approved.snapshot.sourcePolicy!==(approved.includePublicSources?"eligible-public-citations":"none"))throw mismatch();
    const headers={...guard(),"Content-Type":"application/json"};
    // Exactly one POST for this explicit approval. Lost response -> GET only.
    const body=readCombinationPublishRequest({library,workId:id,baseVersion:head,expectedSchema:approved.schema,expectedDigest:approved.digest,includePublicSources:approved.includePublicSources,confirmLocal:true,confirmUpgrade:approved.schema<13});
    const marker=JSON.stringify([approved.digest,approved.schema,approved.includePublicSources]);
    const submit=async()=>{
      guard();
      if(localStorage.getItem(pendingKey)!==null)throw new CombinationPublicationUnconfirmed("本版已有待核对提交；仅读取发布记录，不重复提交。");
      localStorage.setItem(pendingKey,marker);
      const response=await fetch(url,{method:"POST",headers,body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(10000)}).catch(()=>null);
      guard();
      if(response&&response.status>=400&&response.status<500){if(localStorage.getItem(pendingKey)===marker)localStorage.removeItem(pendingKey);
        throw new Error(response.status===409?"源版本、工作库、公开范围或预检摘要已变化，未冻结。":"组合快照未获确认，请重新核对。");}
      try{const entry=(await list()).find(e=>e.version===head);if(!entry)throw mismatch();const record=await read(head,entry);if(record.digest!==approved.digest||record.confirmation.library!==library||record.confirmation.expectedSchema!==approved.schema||record.confirmation.includePublicSources!==approved.includePublicSources||combinationPublicBody(record.snapshot)!==canonical)throw mismatch();return record;}
      catch{throw new CombinationPublicationUnconfirmed("提交结果尚未核实；仅刷新发布目录或读取此版本，不要重复提交。");}
    };
    if(typeof navigator!=="undefined"&&navigator.locks){return navigator.locks.request(pendingKey,{ifAvailable:true},lock=>{
      if(!lock)throw new CombinationPublicationUnconfirmed("另一标签正在核对本版，未重复提交。");return submit();});}
    return submit();
  }
  return {list,preview,read,save};
}
