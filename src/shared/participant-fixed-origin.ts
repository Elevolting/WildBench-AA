import type {FixedPin,FixedSelection} from "./participant-fixed-side";
import {sameDocumentValue} from "./document-json";

export type FixedOriginState="registered"|"missing"|"not-entered"|"no-source";
export interface FixedOriginRow {copyRow:string; rosterRow:string; participantId:string; recipeDigest:string; sourceRow:string|null; run:string|null; state:FixedOriginState; originalValue:number|null}
export interface FixedOrigin {schema:1;source:FixedPin;choice:FixedSelection;originalTitle:string;copyColumn:string;basis:{label:string;unit:string|null;format:string;better:"higher"|"lower";scale:"linear"|"log";reversed:boolean;displaySuffix:string|null};rows:FixedOriginRow[]}
const err=()=>new TypeError("固定侧矩阵须保留本地来源版、原选择及稳定行列映射。原文件未更改。");
const obj=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const local=(v:unknown):v is string=>typeof v==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const name=(v:unknown,max=160):v is string=>typeof v==="string"&&!!v&&v.length<=max&&v.trim()===v&&!/\p{Cc}/u.test(v);
const who=(v:unknown):v is string=>typeof v==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/.test(v);
export function readFixedOrigin(v:unknown):FixedOrigin{
  if(!obj(v,["schema","source","choice","originalTitle","copyColumn","basis","rows"])||v.schema!==1||!local(v.copyColumn)||!name(v.originalTitle,100))throw err();
  const s=v.source,c=v.choice,b=v.basis;
  if(!obj(b,["label","unit","format","better","scale","reversed","displaySuffix"])||!name(b.label)||b.unit!==null&&!name(b.unit)||!name(b.format,24)||(b.better!=="higher"&&b.better!=="lower")||(b.scale!=="linear"&&b.scale!=="log")||typeof b.reversed!=="boolean"||(b.displaySuffix!==null&&(typeof b.displaySuffix!=="string"||b.displaySuffix.length>32)))throw err();
  if(!obj(s,["library","kind","id","version"])||!local(s.library)||!local(s.id)||(s.kind!=="ranking"&&s.kind!=="matrix")||
    typeof s.version!=="number"||!Number.isSafeInteger(s.version)||s.version<1||
    !obj(c,["anchorRowId","slot","columnId","picks"])||!name(c.anchorRowId)||!name(c.columnId)||(c.slot!==0&&c.slot!==1)||
    !Array.isArray(c.picks)||c.picks.length>200||!Array.isArray(v.rows)||v.rows.length<1||v.rows.length>200)throw err();
  const picks=c.picks.map((p:unknown)=>{if(!obj(p,["participantId","sourceRowId","runId"])||!who(p.participantId)||!name(p.sourceRowId)||!name(p.runId))throw err();
    return {participantId:p.participantId,sourceRowId:p.sourceRowId,runId:p.runId};});
  const rows=v.rows.map((r:unknown):FixedOriginRow=>{
    if(!obj(r,["copyRow","rosterRow","participantId","recipeDigest","sourceRow","run","state","originalValue"])||!local(r.copyRow)||!name(r.rosterRow)||
      !who(r.participantId)||typeof r.recipeDigest!=="string"||!/[a-f0-9]{64}/.test(r.recipeDigest)||r.recipeDigest.length!==64||
      (r.originalValue!==null&&(typeof r.originalValue!=="number"||!Number.isFinite(r.originalValue)))||
      (r.state!=="registered"&&r.state!=="missing"&&r.state!=="not-entered"&&r.state!=="no-source")||
      (r.state==="no-source"?(r.sourceRow!==null||r.run!==null||r.originalValue!==null):(!name(r.sourceRow)||!name(r.run)))||
      (r.state==="registered"&&r.originalValue===null)||(r.state==="missing"&&r.originalValue!==null))throw err();
    return {copyRow:r.copyRow,rosterRow:r.rosterRow,participantId:r.participantId,recipeDigest:r.recipeDigest,
      sourceRow:r.sourceRow as string|null,run:r.run as string|null,state:r.state,originalValue:r.originalValue};
  });
  if(new Set(rows.map(r=>r.copyRow)).size!==rows.length||new Set(rows.map(r=>r.participantId)).size!==rows.length||
    new Set(picks.map(r=>r.participantId)).size!==picks.length||picks.some(p=>!rows.some(r=>r.participantId===p.participantId&&r.sourceRow===p.sourceRowId&&r.run===p.runId)))throw err();
  return {schema:1,source:{library:s.library,id:s.id,kind:s.kind,version:s.version},choice:{anchorRowId:c.anchorRowId,slot:c.slot,columnId:c.columnId,picks},originalTitle:v.originalTitle,copyColumn:v.copyColumn,basis:{label:b.label,unit:b.unit as string|null,format:b.format,better:b.better,scale:b.scale,reversed:b.reversed,displaySuffix:b.displaySuffix as string|null},rows};
}
export function fixedOriginOf(text:unknown):FixedOrigin|undefined {
  if(typeof text!=="string"||!text.includes("fixedSideOrigin")&&!/"version"\s*:\s*5\b/.test(text))return undefined;
  const o=JSON.parse(text);if(!o||typeof o!=="object"||Array.isArray(o)||(!Object.hasOwn(o,"fixedSideOrigin")&&o.version!==5))return undefined;
  if(o.version!==5||!Object.hasOwn(o,"fixedSideOrigin"))throw err();return readFixedOrigin(o.fixedSideOrigin);
}
export function unchangedFixedOrigin(a?:FixedOrigin,b?:FixedOrigin){if(!sameDocumentValue(a,b))throw new TypeError("不能在既有作品加入、替换或移除固定侧原始来源；可编辑当前副本的标题、样式与数据。");}
