import { benchmarkParticipantKey, type BenchmarkMember, type BenchmarkParticipant } from "./benchmark-participant";
import type {ChartMeasure} from "./charts/chart-spec";
import { participantCaption, participantLabelScope } from "./participant-display";

export interface FixedPin {library:string; id:string; kind:"ranking"|"matrix"; version:number}
export interface FixedMetric {id:string; label:string; unit:string; better:"higher"|"lower"; measure?:ChartMeasure; displaySuffix?:string}
export interface FixedEntrant {rowId:string; name:string; participant:BenchmarkParticipant; provider?:string; group?:string}
export interface FixedReading {
  sourceRowId:string; runId:string; columnId:string; participantId:string; recipe:string;
  state:"registered"|"missing"|"not-entered"|"unbound"; value:number|null; origin:string;
}
export interface FixedSource {pin:FixedPin; title:string; metrics:FixedMetric[]; roster:FixedEntrant[]; readings:FixedReading[]}
export interface FixedPick {participantId:string;sourceRowId:string;runId:string}
export interface FixedSelection {anchorRowId:string; slot:0|1; columnId:string; picks:FixedPick[]}
export interface FixedResult {
  entrant:FixedEntrant; caption:string; state:FixedReading["state"]|"choose-run"|"no-source";
  records:FixedReading[]; selected?:FixedReading; value:number|null;
}

const changed="配置、原指标或指定测次与当前已存来源不符，请重新选择。";
function stable(m:BenchmarkMember) {
  return JSON.stringify([m.kind,m.catalogId,m.role,m.version,m.endpoint,m.effort,m.serviceTier,m.configuration]);
}
function sameSlot(a:BenchmarkParticipant,b:BenchmarkParticipant,slot:0|1){
  const other=slot===0?1:0;
  return a.mode!=="solo" && a.mode===b.mode && a.members.length===2 && b.members.length===2 &&
    a.members[other].kind===b.members[other].kind && stable(a.members[slot])===stable(b.members[slot]);
}
export function sameFixedPin(a:FixedPin,b:FixedPin){
  return a.library===b.library && a.id===b.id && a.kind===b.kind && a.version===b.version;
}

/** One output per specific entrant, not per equal name/score or equal recipe. Two original
 * runs for that entrant require an explicit pick. A selected slot is never an unordered pair. */
export function fixedSideRows(source:FixedSource,s:FixedSelection):FixedResult[] {
  const roster=participantLabelScope(source.roster), byRow=new Map(roster.map(r=>[r.rowId,r]));
  const anchor=byRow.get(s.anchorRowId);
  if(!anchor || anchor.participant.mode==="solo" || (s.slot!==0&&s.slot!==1) ||
      !source.metrics.some(c=>c.id===s.columnId) || byRow.size!==roster.length)throw new TypeError(changed);
  const group=new Map<string,FixedEntrant>(), recs=new Map<string,FixedReading[]>(), keys=new Set<string>();
  for(const row of roster)if(sameSlot(anchor.participant,row.participant,s.slot)){
    const prior=group.get(row.participant.id);
    if(prior && benchmarkParticipantKey(prior.participant)!==benchmarkParticipantKey(row.participant))throw new TypeError(changed);
    if(!prior)group.set(row.participant.id,row);
  }
  for(const r of source.readings){
    if(r.columnId!==s.columnId)continue;
    const row=byRow.get(r.sourceRowId);
    if(!row||!group.has(row.participant.id))continue;
    const key=JSON.stringify([r.sourceRowId,r.runId]);
    if(keys.has(key))throw new TypeError("同一来源行的测次标识重复，请先核对原记录。");
    keys.add(key);
    const bound=r.participantId===row.participant.id && r.recipe===benchmarkParticipantKey(row.participant);
    const reading=bound?r:{...r,state:"unbound" as const};
    if(reading.state==="registered" && (typeof r.value!=="number"||!Number.isFinite(r.value)))throw new TypeError("已登记记录需要有限原值；缺测请保留缺测。");
    const list=recs.get(row.participant.id)??[];list.push(reading);recs.set(row.participant.id,list);
  }
  const picks=new Map(s.picks.map(p=>[p.participantId,p]));
  if(picks.size!==s.picks.length || [...picks.keys()].some(id=>!group.has(id)))throw new TypeError(changed);
  return [...group].map(([id,entrant])=>{
    const records=recs.get(id)??[], pick=picks.get(id);
    const selected=pick?records.find(r=>r.sourceRowId===pick.sourceRowId&&r.runId===pick.runId):records.length===1?records[0]:undefined;
    if(pick&&!selected)throw new TypeError(changed);
    const state=selected?.state??(records.length?"choose-run":"no-source");
    return {entrant,caption:participantCaption(entrant)!,records,selected,state,value:state==="registered"?selected!.value:null};
  });
}

const shape=(o:unknown,fields:readonly string[]):o is Record<string,unknown>=>!!o&&typeof o==="object"&&!Array.isArray(o)&&
  Object.keys(o).length===fields.length&&fields.every(k=>Object.hasOwn(o,k));
const key=(s:unknown):s is string=>typeof s==="string"&&s.length>0&&s.length<=512&&!/\p{Cc}/u.test(s);
export function writeFixedChoice(source:FixedSource,selection:FixedSelection):string {
  fixedSideRows(source,selection);
  return JSON.stringify({type:"wildbench-fixed-side-choice",version:1,source:{...source.pin},
    selection:{anchorRowId:selection.anchorRowId,slot:selection.slot,columnId:selection.columnId,picks:selection.picks.map(p=>({...p}))}},null,2);
}
/** Only work and row pointers, NOT measurements, endpoints, private recipes, or a work backup. */
export function readFixedChoice(source:FixedSource,text:string):FixedSelection{
  if(!text || text.length>120000)throw new RangeError("选择文件过大或为空。");
  const raw:unknown=JSON.parse(text);
  if(!shape(raw,["type","version","source","selection"])||raw.type!=="wildbench-fixed-side-choice"||raw.version!==1)throw new TypeError("不是固定侧选择文件。");
  const p=raw.source,s=raw.selection,w=source.pin;
  if(!shape(p,["library","id","kind","version"])||p.library!==w.library||p.id!==w.id||p.kind!==w.kind||p.version!==w.version)throw new TypeError("须打开相同工作库、来源作品和保存版本；不会借用其他版本。");
  if(!shape(s,["anchorRowId","slot","columnId","picks"])||!key(s.anchorRowId)||!key(s.columnId)||(s.slot!==0&&s.slot!==1)||
     !Array.isArray(s.picks)||s.picks.length>source.roster.length)throw new TypeError(changed);
  const picks=s.picks.map((x:unknown)=>{
    if(!shape(x,["participantId","sourceRowId","runId"])||!key(x.participantId)||!key(x.sourceRowId)||!key(x.runId))throw new TypeError(changed);
    return {participantId:x.participantId,sourceRowId:x.sourceRowId,runId:x.runId};
  });
  const result={anchorRowId:s.anchorRowId,slot:s.slot as 0|1,columnId:s.columnId,picks};fixedSideRows(source,result);return result;
}
