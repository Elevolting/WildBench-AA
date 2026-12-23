import {createHash} from "node:crypto";
import {readDocumentJson} from "../../shared/document-json";
import {validId} from "../../shared/work-library";
import {protectedChartWorkKind} from "../../shared/charts/chart-work-document";
import {readChartDocument,type ChartDocument} from "../../shared/charts/chart-document";
import {projectNativeVisiblePublication,readNativeVisiblePublication,nativeVisibleBody} from "../../shared/charts/native-visible-publication";
import type {Snapshot} from "./store";

export function nativeIssue(code:"INVALID"|"VERSION_CONFLICT"="INVALID"):never {
  throw Object.assign(new Error(code),{code});
}
export const nativeDigest=(body:string)=>createHash("sha256").update(body,"utf8").digest("hex");
export const sourceVersion=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=1;
const hex=/^[0-9a-f]{64}$/;
export const nativeHash=(v:unknown):v is string=>typeof v==="string"&&hex.test(v);
export const nativeDate=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export const nativeKind=(kind:string)=>["histogram","bullet","area-bubble","band-line"].includes(kind);
export function ordinaryChartSource(source:Snapshot){
  if(!validId(source.id)||!sourceVersion(source.version)||source.body.id!==source.id)nativeIssue();
  const text=source.body.document;
  if(source.body.kind!=="chart"||typeof text!=="string")return null;
  try{
    if(protectedChartWorkKind(text))return null;
    return readChartDocument(text);
  }catch{return nativeIssue();}
}
export function visibleNativeSource(source:Snapshot){
  const doc=ordinaryChartSource(source);
  return doc&&nativeKind(doc.spec.kind)?doc:null;
}
export function visibleNativeDocumentProjection(doc:ChartDocument) {
  try{return projectNativeVisiblePublication(doc);}catch{return nativeIssue();}
}
export function visibleNativeProjection(source:Snapshot) {
  const doc=visibleNativeSource(source);return doc?visibleNativeDocumentProjection(doc):null;
}
export function isSchema4Body(bytes:unknown):boolean{
  if(typeof bytes!=="string")return false;
  try{const raw=JSON.parse(bytes);return !!raw&&typeof raw==="object"&&raw.schema===4;}catch{return false;}
}
// Verify all three: canonical allowlisted body, hash of the actual bytes, and
// *independent projection of the exact source revision*, never today's head.
export function checkedNativeRecord(row:Record<string,unknown>,source:Snapshot) {
  const {id,version,body,digest,publishedAt}=row;
  if(!validId(id)||!sourceVersion(version)||id!==source.id||version!==source.version||!nativeDate(publishedAt)||
    !nativeHash(digest)||typeof body!=="string"||Buffer.byteLength(body)>1024*1024||nativeDigest(body)!==digest)nativeIssue();
  try{
    const snapshot=readNativeVisiblePublication(readDocumentJson(body));
    const projected=visibleNativeProjection(source);
    if(!projected||nativeVisibleBody(snapshot)!==body||nativeVisibleBody(projected)!==body)nativeIssue();
    return {id,version,digest,publishedAt,snapshot};
  }catch{return nativeIssue();}
}
