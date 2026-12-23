import {benchmarkParticipantKey} from "./benchmark-participant";
import {readDocumentJson,type JsonObject} from "./document-json";
import {readMatrixFile,serializeMatrixFile} from "./matrix-document";
import {readModelArtwork} from "./model-artwork";
import {fixedCopyIntent,fixedCopyTokens,projectFixedCopy} from "./participant-fixed-copy";
import {unchangedFixedOrigin} from "./participant-fixed-origin";
import {sameFixedPin,type FixedPin,type FixedSource} from "./participant-fixed-side";
import {fixedMatrixSource,fixedRankingSource} from "./participant-fixed-source";
import {unchangedGainOrigin} from "./participant-gain-origin";
import {gainWorkIntent,gainWorkTokens,projectGainWork} from "./participant-gain-work";
import {gainWorkSource} from "./participant-gain-work-source";
import {readDatasetFields,readRankingProjectFields} from "./ranking";
import {normalizeDocument} from "./work-items";
import {object,validId,validateBoard} from "./work-library";

export const derivedHandoffFileType="wildbench-private-derived-handoff";
export const derivedHandoffByteLimit=8*1024*1024;
export interface DerivedHandoffSource extends FixedPin {bodyJson:string}
export interface DerivedHandoffRevision {id:string;version:number;document:string}
export interface DerivedHandoffFile {
  type:typeof derivedHandoffFileType;version:1;sourceRevision:DerivedHandoffSource;
  created:DerivedHandoffRevision;current:DerivedHandoffRevision;checksum:string;
}
export interface ReadDerivedHandoff {file:DerivedHandoffFile;canonical:string}
type Sum=(text:string)=>string|Promise<string>;
const invalid=()=>new TypeError("单件私有交接须保留一项来源修订、同一派生作品的创建版和当前版；未写入或重连工作库。");
const mismatch=()=>new TypeError("交接包的作品标识、原值、测次或配置与所附来源重投不一致。");
const version=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=1;
const hex=(s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
function size(s:string){
  if(s.length>derivedHandoffByteLimit||new TextEncoder().encode(s).byteLength>derivedHandoffByteLimit)
    throw new RangeError("单件私有交接包最多 8 MiB；不会截断原数据。");
}
function exact(o:unknown,keys:readonly string[]):o is Record<string,unknown>{
  return !!o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
}
function record(s:string):JsonObject{
  // A second spelling of a JSON key must not override an archived revision. Bound nesting before decoding.
  const stack:(Set<string>|null)[]=[];
  for(const token of s.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}[\]]/g)){
    const t=token[0];
    if(t==="{"||t==="["){if(stack.length>=96)throw invalid();stack.push(t==="{"?new Set():null);}
    else if(t==="}"||t==="]")stack.pop();
    else if(token[1]){
      const set=stack.at(-1),k:string=JSON.parse(t.slice(0,-token[1].length));
      if(!set||set.has(k))throw invalid();set.add(k);
    }
  }
  const o=readDocumentJson(s);if(!object(o))throw invalid();return o;
}
// Normal product readers may supply omitted defaults. An archive may not hide an extra field in
// an otherwise valid source, or use normalization to silently change a supplied value.
function represented(raw:unknown,known:unknown):boolean{
  if(raw===known)return true;
  if(!raw||!known||typeof raw!=="object"||typeof known!=="object")return false;
  if(Array.isArray(raw)||Array.isArray(known))return Array.isArray(raw)&&Array.isArray(known)&&
    raw.length===known.length&&raw.every((v,i)=>represented(v,known[i]));
  return Object.entries(raw).every(([k,v])=>Object.hasOwn(known,k)&&represented(v,(known as Record<string,unknown>)[k]));
}
function source(v:unknown):DerivedHandoffSource{
  if(!exact(v,["library","kind","id","version","bodyJson"])||!validId(v.library)||!validId(v.id)||
      (v.kind!=="ranking"&&v.kind!=="matrix")||!version(v.version)||typeof v.bodyJson!=="string")throw invalid();
  return {library:v.library,kind:v.kind,id:v.id,version:v.version,bodyJson:v.bodyJson};
}
function revision(v:unknown):DerivedHandoffRevision{
  if(!exact(v,["id","version","document"])||!validId(v.id)||!version(v.version)||typeof v.document!=="string")throw invalid();
  return {id:v.id,version:v.version,document:v.document};
}
function matrixDocument(text:string,versions:readonly number[]){
  const raw=record(text);
  if(typeof raw.version!=="number"||!versions.includes(raw.version))throw invalid();
  const normalized=normalizeDocument("matrix",text);
  if(!represented(raw,readDocumentJson(normalized)))throw invalid();
  return readMatrixFile(text);
}
function sourceBody(s:DerivedHandoffSource):JsonObject{
  const body=record(s.bodyJson);
  if(body.id!==s.id)throw invalid();
  if(s.kind==="matrix"){
    if(!exact(body,["kind","id","document"])||body.kind!=="matrix"||typeof body.document!=="string")throw invalid();
    matrixDocument(body.document,[1,2]);
  }else{
    const input=body.dataset;if(!object(input))throw invalid();
    validateBoard(body,s.id);
    const dataset=readDatasetFields(input),project=readRankingProjectFields(body,dataset);
    if(!represented(body,{id:s.id,updatedAt:body.updatedAt,...project,
      ...(body.artwork===undefined?{}:{artwork:readModelArtwork(body.artwork)})}))throw invalid();
  }
  return body;
}
type Check=Generator<string,ReadDerivedHandoff,string>;
function* digest(text:string):Generator<string,string,string>{const result=yield text;if(!hex(result))throw invalid();return result;}
function* recipes(data:FixedSource):Generator<string,Map<string,string>,string>{
  const hashes=new Map<string,string>();
  for(const r of data.roster){const key=benchmarkParticipantKey(r.participant);if(!hashes.has(key))hashes.set(key,yield* digest(key));}
  return hashes;
}
function* verify(s:DerivedHandoffSource,created:DerivedHandoffRevision,current:DerivedHandoffRevision,expected?:string):Check{
  if(created.version!==1||created.id!==current.id||s.id===created.id||
      (current.version===1&&current.document!==created.document))throw invalid();
  const payload={type:derivedHandoffFileType,version:1 as const,sourceRevision:s,created,current} as const;
  // This digest protects the exact UTF-8 content against transport errors. It is not a signature or a claim
  // that the receiver has access to the source library. Verify creation independently of the checksum.
  const content=JSON.stringify(payload);size(content);
  const checksum=yield* digest(content);if(expected!==undefined&&checksum!==expected)throw mismatch();
  const file={...payload,checksum},canonical=JSON.stringify(file);size(canonical);
  const body=sourceBody(s);
  const original=matrixDocument(created.document,[5,6]),next=current.document===created.document?original:matrixDocument(current.document,[5,6]);
  // Never pass bodyJson as part of a pin: recipe/source signatures use exactly the four source coordinates.
  const p:FixedPin={library:s.library,kind:s.kind,id:s.id,version:s.version};
  let reconstructed:string;
  if(original.fixedSideOrigin){
    const o=original.fixedSideOrigin;
    if(!next.fixedSideOrigin||next.gainOrigin||!sameFixedPin(o.source,p))throw mismatch();
    unchangedFixedOrigin(o,next.fixedSideOrigin);
    const data=p.kind==="ranking"?fixedRankingSource(readDatasetFields(body.dataset as JsonObject),p):
      fixedMatrixSource(readMatrixFile(body.document as string),p);
    const seed=yield* digest(fixedCopyIntent(data,o.choice,o.originalTitle).input);
    if(fixedCopyTokens(seed).id!==created.id)throw mismatch();
    reconstructed=serializeMatrixFile(projectFixedCopy(data,o.choice,o.originalTitle,seed,yield* recipes(data)));
  }else if(original.gainOrigin){
    const o=original.gainOrigin;
    if(!next.gainOrigin||next.fixedSideOrigin||!sameFixedPin(o.baseline.record.source,p)||o.copyId!==created.id)throw mismatch();
    unchangedGainOrigin(o,next.gainOrigin);
    const data=gainWorkSource(p,body),hashes=yield* recipes(data.source);
    const sheet={title:o.originalTitle,baseline:o.baseline,combination:o.combination};
    const seed=yield* digest(gainWorkIntent(data,sheet,hashes).input);
    if(gainWorkTokens(seed).id!==created.id)throw mismatch();
    reconstructed=serializeMatrixFile(projectGainWork(data,sheet,seed,hashes));
  }else throw invalid();
  if(normalizeDocument("matrix",reconstructed)!==created.document)throw mismatch();
  return {file,canonical};
}
function unpack(text:string):Check{
  size(text);const o=record(text);
  if(!exact(o,["type","version","sourceRevision","created","current","checksum"])||o.type!==derivedHandoffFileType||
    o.version!==1||!hex(o.checksum))throw invalid();
  return verify(source(o.sourceRevision),revision(o.created),revision(o.current),o.checksum);
}
async function asyncCheck(check:Check,sha256:Sum):Promise<ReadDerivedHandoff>{
  let step=check.next();while(!step.done)step=check.next(await sha256(step.value));return step.value;
}
export function readPrivateDerivedHandoffSync(text:string,sha256:(text:string)=>string):ReadDerivedHandoff{
  const check=unpack(text);let step=check.next();while(!step.done)step=check.next(sha256(step.value));return step.value;
}
export async function readPrivateDerivedHandoff(text:string,sha256:Sum):Promise<ReadDerivedHandoff>{
  return asyncCheck(unpack(text),sha256);
}
export async function writePrivateDerivedHandoff(sourceRevision:DerivedHandoffSource,created:DerivedHandoffRevision,current:DerivedHandoffRevision,sha256:Sum):Promise<string>{
  const s=source(sourceRevision),initial=revision(created),latest=revision(current);
  // Reject oversized component input before building an escaped envelope. The final combined limit is checked above.
  for(const text of [s.bodyJson,initial.document,latest.document])size(text);
  return (await asyncCheck(verify(s,initial,latest),sha256)).canonical;
}
