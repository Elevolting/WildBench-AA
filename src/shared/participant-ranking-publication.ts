import {sameDocumentValue,type JsonObject} from "./document-json";
import {sameBenchmarkParticipant} from "./benchmark-participant";
import {readDatasetFields,readRankingProjectFields,compareMetric,competitionRanks,type RankedModel} from "./ranking";
import {MODEL_LABEL_MAX_LENGTH,RANKING_MODEL_LIMIT,RANKING_TEXT_LIMITS} from "./ranking-limits";
import {defaultPresentation,rankingLimits} from "./ranking-presentation";
import {selectRankingPublication} from "./ranking-roster";
import {hasIdentityChange,hasParticipantBinding} from "./score-measurement";
import {participantLabelScope,publicParticipantVariant} from "./participant-display";
import {readPublicMeasurements,type PublicMeasurement} from "./matrix-public-sources";
import {exactPublicationObject as exact,publicationIssue as invalid,publicationText as text,readPublicComposition,projectPublicComposition,type PublicComposition} from "./public-participant";

type State="author-value"|"edited-value"|"identity-unmatched"|"historical-composition-withheld";
export interface PublicRankEntry {id:string;name:string;provider:string;composition:PublicComposition|null;variant:number|null;status:State;value:number;rank:number}
export interface CombinationRankingPublication{
  schema:5;kind:"ranking";mode:"raw";title:string;displayOrder:"score"|"manual";topN:number;
  metric:{id:"c1";label:string;better:"higher"|"lower";displaySuffix:string|null};
  valueBasis:"author-registered-not-independently-verified";rows:PublicRankEntry[];pk:{left:string;right:string}|null;
  sourcePolicy:"none"|"eligible-public-citations";citations:PublicMeasurement[];
}
const basis="author-registered-not-independently-verified" as const;
function publicId(x:unknown):x is string{return typeof x==="string"&&/^p[1-9]\d{0,2}$/.test(x)&&Number(x.slice(1))<=RANKING_MODEL_LIMIT;}
function score(x:unknown){if(typeof x!=="number"||!Number.isFinite(x)||Math.abs(x)>1e9)return invalid();return x===0?0:x;}
function ranks<T extends {value:number}>(rows:readonly T[],better:"higher"|"lower"){
  return competitionRanks(rows.map(r=>({name:"",provider:"",score:r.value,cost:null,publicApi:null})),better==="lower"?"asc":"desc");
}
function viewRow(raw:unknown):PublicRankEntry {
  if(!exact(raw,["id","name","provider","composition","variant","status","value","rank"])||!publicId(raw.id)||
    raw.variant!==null&&(!Number.isInteger(raw.variant)||Number(raw.variant)<1||Number(raw.variant)>RANKING_MODEL_LIMIT)||
    !Number.isInteger(raw.rank)||Number(raw.rank)<1||Number(raw.rank)>RANKING_MODEL_LIMIT)return invalid();
  const status=raw.status;if(status!=="author-value"&&status!=="edited-value"&&status!=="identity-unmatched"&&status!=="historical-composition-withheld")return invalid();
  const composition=raw.composition===null?null:readPublicComposition(raw.composition);
  if((status==="historical-composition-withheld"&&composition)||(!composition&&raw.variant!==null))return invalid();
  return {id:raw.id,name:text(raw.name,MODEL_LABEL_MAX_LENGTH),provider:text(raw.provider,RANKING_TEXT_LIMITS.provider),
    composition,variant:raw.variant===null?null:Number(raw.variant),status,value:score(raw.value),rank:Number(raw.rank)};
}
/** Recompute the public order, ranks, visible pair and citation bindings. This proves internal
 * consistency only; a store must separately reproject the actual immutable source revision. */
export function recomputeCombinationRanking(raw:unknown):CombinationRankingPublication{
  if(!exact(raw,["schema","kind","mode","title","displayOrder","topN","metric","valueBasis","rows","pk","sourcePolicy","citations"])||
    raw.schema!==5||raw.kind!=="ranking"||raw.mode!=="raw"||raw.valueBasis!==basis||
    raw.displayOrder!=="score"&&raw.displayOrder!=="manual"||!rankingLimits.some(n=>n===raw.topN)||
    raw.sourcePolicy!=="none"&&raw.sourcePolicy!=="eligible-public-citations"||!Array.isArray(raw.rows)||!raw.rows.length||
    raw.rows.length>(Number(raw.topN)||RANKING_MODEL_LIMIT))return invalid();
  const m=raw.metric;if(!exact(m,["id","label","better","displaySuffix"])||m.id!=="c1"||m.better!=="higher"&&m.better!=="lower")return invalid();
  // A presentation suffix is a label only, not a registered unit and not permission to convert values.
  const suffix=m.displaySuffix;
  if(suffix!==null&&suffix!=="%"&&suffix!==" 分"&&suffix!==" Elo"&&suffix!==" tok/s"&&suffix!==" ms")return invalid();
  const metric={id:"c1" as const,label:text(m.label,50),better:m.better as "higher"|"lower",displaySuffix:suffix},rows=Array.from(raw.rows,viewRow);
  if(!rows.some(r=>r.composition||r.status==="historical-composition-withheld"))return invalid();
  const ids=rows.map(r=>r.id),index=new Map(ids.map((id,i)=>[id,i]));if(index.size!==ids.length)return invalid();
  const rating=ranks(rows,metric.better);
  for(let i=0;i<rows.length;i++){const row=rows[i],prev=rows[i-1];if(row.rank!==rating.get(row.value))return invalid();
    if(!prev)continue;const delta=raw.displayOrder==="manual"?0:compareMetric(prev.value,row.value,metric.better==="lower"?"asc":"desc");
    if(delta>0||delta===0&&Number(prev.id.slice(1))>=Number(row.id.slice(1)))return invalid();
  }
  let pk:CombinationRankingPublication["pk"]=null;if(raw.pk!==null){const c=raw.pk;if(!exact(c,["left","right"])||!publicId(c.left)||!publicId(c.right)||
    c.left===c.right||!index.has(c.left)||!index.has(c.right))return invalid();pk={left:c.left,right:c.right};}
  const citations=readPublicMeasurements(raw.citations,ids,["c1"]);if(raw.sourcePolicy==="none"&&citations.length)return invalid();
  for(let i=0;i<citations.length;i++){const cit=citations[i],at=index.get(cit.rowId)!,row=rows[at];if(!row.composition||
    row.status!=="author-value"&&row.status!=="edited-value"||cit.handEdited!==(row.status==="edited-value")||
    i>0&&index.get(citations[i-1].rowId)!>=at)return invalid();}
  return {schema:5,kind:"ranking",mode:"raw",title:text(raw.title,100),displayOrder:raw.displayOrder,topN:Number(raw.topN),metric,valueBasis:basis,
    rows,pk,sourcePolicy:raw.sourcePolicy,citations};
}
export function combinationRankingBody(value:unknown):string{return JSON.stringify(recomputeCombinationRanking(value));}
export function decodeCombinationRanking(body:string):CombinationRankingPublication{
  if(typeof body!=="string"||body.length>4*1024*1024)return invalid();
  const parsed=recomputeCombinationRanking(JSON.parse(body));if(JSON.stringify(parsed)!==body)return invalid();return parsed;
}
function state(r:RankedModel):State{
  if(!r.participant&&hasParticipantBinding(r))return "historical-composition-withheld";
  if(hasIdentityChange(r))return "identity-unmatched";
  return r.originalMeasurement&&r.originalMeasurement.score!==r.score?"edited-value":"author-value";
}
function eligible(row:RankedModel,id:string):PublicMeasurement[]{
  const src=row.originalMeasurement,ev=src?.evaluation;
  if(!row.participant||!src?.participant||!ev||hasIdentityChange(row)||!sameBenchmarkParticipant(row.participant,src.participant))return [];
  try{return readPublicMeasurements([{rowId:id,columnId:"c1",dataset:ev.dataset,datasetVersion:ev.datasetVersion,
    sourceUrl:src.sourceUrl,handEdited:row.score!==src.score}],[id],["c1"]);}catch{return [];}
}
/** Explicitly selected source policy. No database writes or network requests. Old schema 3 is not changed. */
export function projectCombinationRanking(body:JsonObject,includePublicSources:boolean=false):CombinationRankingPublication{
  if(typeof includePublicSources!=="boolean"||!body.dataset||typeof body.dataset!=="object"||Array.isArray(body.dataset)||"kind" in body||"document" in body)return invalid();
  const ds=readDatasetFields(body.dataset),{studioPresentation:pres=defaultPresentation}=readRankingProjectFields(body,ds);
  const whole=participantLabelScope(ds.models).map((r,i)=>({...r,neutral:"p"+(i+1)})),selected=selectRankingPublication(whole,ds,"visible",String(pres.topN)).displayModels;
  if(!selected.some(hasParticipantBinding))return invalid();
  const better=ds.sortDirection==="asc"?"lower":"higher",rating=competitionRanks(selected,ds.sortDirection??"desc");
  const rows=selected.map(r=>({id:r.neutral,name:r.name,provider:r.provider,composition:r.participant?projectPublicComposition(r.participant):null,
    variant:publicParticipantVariant(r),status:state(r),value:r.score,rank:rating.get(r.score)!}));
  const lookup=new Map(selected.flatMap(r=>r.rowId?[[r.rowId,r.neutral] as const]:[]));
  const a=pres.comparison&&lookup.get(pres.comparison.left),b=pres.comparison&&lookup.get(pres.comparison.right);
  const snap=recomputeCombinationRanking({schema:5,kind:"ranking",mode:"raw",title:ds.title,displayOrder:ds.displayOrder??"score",topN:pres.topN,
    metric:{id:"c1",label:ds.metric,better,displaySuffix:ds.studioPreview?.scoreSuffix||null},valueBasis:basis,rows,
    pk:a&&b&&a!==b?{left:a,right:b}:null,sourcePolicy:includePublicSources?"eligible-public-citations":"none",citations:includePublicSources?selected.flatMap(r=>eligible(r,r.neutral)):[]});
  return snap;
}
/** Used by the storage verifier against a specific historical revision, never against a latest draft. */
export function frozenCombinationRankingMatchesSource(body:JsonObject,wire:string):boolean{
  try{const frozen=decodeCombinationRanking(wire),again=projectCombinationRanking(body,frozen.sourcePolicy==="eligible-public-citations");
    return sameDocumentValue(frozen,again)&&JSON.stringify(again)===wire;}catch{return false;}
}
