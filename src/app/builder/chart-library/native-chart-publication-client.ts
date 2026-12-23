import { apiPrefix } from "../../../shared/import-api";
import { nativeChartPublicationRoute, publicationDigest, readNativeChartPublishRequest, type NativeChartPublishRequest } from "../../../shared/native-chart-publication-route";
import { readNativeVisiblePublication, nativeVisibleBody, type NativeVisiblePublication } from "../../../shared/charts/native-visible-publication";
import { validId } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";

export type NativePublicationOwner={library:string;id:string;version:number};
type Stamp={version:number;digest:string;publishedAt:string;edition:number};
type Prefix={schema:number;id:string;library:string};
export type NativePublicationIndex=Prefix&{publications:Stamp[]};
export type NativePublicationPreview=Prefix&{version:number;digest:string;snapshot:NativeVisiblePublication};
export type NativePublicationReceipt=NativePublicationPreview&Stamp;
export class NativePublicationHttpError extends Error {
  constructor(readonly status:number){super(status===404?"尚未读到指定版本的数据快照。":
    status===403?"请先核对并加入同一台本地工作库。":
    status===409?"作品、库格式或摘要已变化，未确认原操作；请先只读核对。":
    status===422?"源版本或可见数据不符合数据快照范围。请核对名称、厂商、数值及单位；原稿不因发布改变。":
    "本次数据快照请求未获确认。若有待核记录，请勿重复提交。");}
}
function invalid():never {throw new TypeError("本地数据快照回执不完整或与原作品不符。");}
function exact(raw:unknown,keys:string[]) {
  if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length!==keys.length||!keys.every(k=>Object.hasOwn(raw,k)))return invalid();
  return raw as Record<string,unknown>;
}
const pos=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>0;
function prefix(raw:Record<string,unknown>,owner:NativePublicationOwner):Prefix {
  if(raw.library!==owner.library||raw.id!==owner.id||!pos(raw.schema)||raw.schema<5||raw.schema>12)return invalid();
  return {schema:raw.schema,library:owner.library,id:owner.id};
}
function stamp(raw:Record<string,unknown>):Stamp {
  if(!pos(raw.version)||!pos(raw.edition)||!publicationDigest(raw.digest)||typeof raw.publishedAt!=="string"||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(raw.publishedAt)||
      !Number.isFinite(Date.parse(raw.publishedAt))||new Date(raw.publishedAt).toISOString()!==raw.publishedAt)return invalid();
  return {version:raw.version,edition:raw.edition,digest:raw.digest,publishedAt:raw.publishedAt};
}
export function readNativePublicationIndex(raw:unknown,owner:NativePublicationOwner):NativePublicationIndex {
  const v=exact(raw,["schema","library","id","publications"]);const p=prefix(v,owner);
  if(!Array.isArray(v.publications)||v.publications.length>5000)return invalid();
  const entries=v.publications.map(x=>stamp(exact(x,["version","digest","publishedAt","edition"])));
  if((p.schema!==12&&entries.length)||entries.some((x,i)=>x.version>owner.version||x.edition!==entries.length-i||i>0&&entries[i-1].version<=x.version))return invalid();
  return {...p,publications:entries};
}
export function verifyNativePublication(raw:unknown,owner:NativePublicationOwner,version:number,isReceipt:true):Promise<NativePublicationReceipt>;
export function verifyNativePublication(raw:unknown,owner:NativePublicationOwner,version:number,isReceipt:false):Promise<NativePublicationPreview>;
export function verifyNativePublication(raw:unknown,owner:NativePublicationOwner,version:number,isReceipt:boolean):Promise<NativePublicationPreview|NativePublicationReceipt>;
export async function verifyNativePublication(raw:unknown,owner:NativePublicationOwner,version:number,isReceipt:boolean) {
  const keys=["schema","library","id","version","digest","snapshot"];
  const v=exact(raw,isReceipt?[...keys,"publishedAt","edition"]:keys),p=prefix(v,owner);
  if(v.version!==version||version>owner.version||!publicationDigest(v.digest)||(isReceipt&&p.schema!==12))return invalid();
  const snapshot=readNativeVisiblePublication(v.snapshot);
  const bytes=new TextEncoder().encode(nativeVisibleBody(snapshot));
  const h=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
  if(h!==v.digest)return invalid();
  const base={...p,version,digest:h,snapshot};
  return isReceipt?{...base,...stamp(v)}:base;
}
export async function requestNativePublication(owner:NativePublicationOwner,suffix:string,input?:NativeChartPublishRequest,signal?:AbortSignal) {
  if(!validId(owner.id)||!validId(owner.library)||!pos(owner.version)||joinedHeaders()["X-WildBench-Library"]!==owner.library)return invalid();
  const timeout=AbortSignal.timeout(12000);
  const response=await fetch(apiPrefix+nativeChartPublicationRoute+"/"+encodeURIComponent(owner.id)+suffix,{
    method:input?"POST":"GET",headers:{...joinedHeaders(),...(input?{"Content-Type":"application/json"}:{})},
    body:input?JSON.stringify(readNativeChartPublishRequest(input)):undefined,cache:"no-store",signal:signal?AbortSignal.any([timeout,signal]):timeout
  });
  if(!response.ok)throw new NativePublicationHttpError(response.status);
  const raw:unknown=await response.json();
  if(joinedHeaders()["X-WildBench-Library"]!==owner.library)return invalid();
  return raw;
}
/** Read-only routes. The panel owns confirmation, any pending write, and the
 * decision to use a definite 404; never recover a failed read by posting. */
export async function loadNativePublicationIndex(owner:NativePublicationOwner,signal:AbortSignal):Promise<NativePublicationIndex> {
  return readNativePublicationIndex(await requestNativePublication(owner,"",undefined,signal),owner);
}
export async function loadNativePublicationPreview(owner:NativePublicationOwner,signal:AbortSignal):Promise<NativePublicationPreview> {
  return verifyNativePublication(await requestNativePublication(owner,"/preview/"+owner.version,undefined,signal),owner,owner.version,false);
}
export async function loadNativePublicationReceipt(owner:NativePublicationOwner,v:number,signal:AbortSignal):Promise<NativePublicationReceipt> {
  return await verifyNativePublication(await requestNativePublication(owner,"/"+v,undefined,signal),owner,v,true);
}
const pendingKey=(owner:NativePublicationOwner)=>"wildbench.native-chart-publication.pending.v1:"+JSON.stringify([owner.library,owner.id]);
export function getNativePublicationPending(owner:NativePublicationOwner):NativeChartPublishRequest|undefined {
  const raw=sessionStorage.getItem(pendingKey(owner));
  if(raw===null)return undefined;
  const p=readNativeChartPublishRequest(JSON.parse(raw));if(p.baseVersion>owner.version)return invalid();return p;
}
export function setNativePublicationPending(owner:NativePublicationOwner,value?:NativeChartPublishRequest){
  const key=pendingKey(owner);
  if(value)sessionStorage.setItem(key,JSON.stringify(readNativeChartPublishRequest(value)));
  else sessionStorage.removeItem(key);
}
export function saveNativePublicationFile(value:NativePublicationReceipt){
  const url=URL.createObjectURL(new Blob([nativeVisibleBody(value.snapshot)],{type:"application/json;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download="native-chart-data-v"+value.version+"-"+value.digest.slice(0,12)+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
