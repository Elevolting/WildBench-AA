import {benchmarkParticipantKey} from "./benchmark-participant";
import {participantCaption} from "./participant-display";
import type {FixedSource} from "./participant-fixed-side";
import type {GainOption,ExistingGainAssay} from "./participant-gain";
import type {RankingDataset} from "./ranking";
import type {MatrixDraft} from "./matrix-document";
export interface GainOriginal {existingAssay?:ExistingGainAssay;observed?:number|null;handEdited?:boolean}
export interface GainInput {source:FixedSource; originals:ReadonlyMap<string,GainOriginal>}
export const gainCell=(row:string,col:string)=>JSON.stringify([row,col]);
export function rankGainInput(source:FixedSource,rank:RankingDataset):GainInput{
  if(source.pin.kind!=="ranking")throw new TypeError("来源不是单榜。");
  const originals=new Map<string,GainOriginal>();
  for(const r of rank.models)if(r.rowId&&r.originalMeasurement){const e=r.originalMeasurement.evaluation;
    originals.set(gainCell(r.rowId,"score"),{observed:r.originalMeasurement.score,...(e?{existingAssay:{benchmark:e.dataset,version:e.datasetVersion,taskSet:e.task,sampleCount:e.sampleCount,...(e.sampleRef?{samples:e.sampleRef}:{})}}:{})});
  }
  return {source,originals};
}
export function matrixGainInput(source:FixedSource,draft:MatrixDraft):GainInput{
  if(source.pin.kind!=="matrix"||draft.fixedSideOrigin||draft.gainOrigin)throw new TypeError("来源须为原始矩阵记录，派生作品不是新的实测。");
  // A citation with handEdited=false does NOT attest an original value, run, entrant or assay.
  const originals=new Map<string,GainOriginal>();for(const x of draft.publicMeasurements??[])originals.set(gainCell(x.rowId,x.columnId),{handEdited:x.handEdited,existingAssay:{benchmark:x.dataset,version:x.datasetVersion}});
  return {source,originals};
}
export async function gainOptions(input:GainInput,digest:(text:string)=>Promise<string|null|undefined>):Promise<GainOption[]>{
  const unique=[...new Set(input.source.roster.map(r=>benchmarkParticipantKey(r.participant)))];
  const hashes=new Map(await Promise.all(unique.map(async k=>{const h=await digest(k);if(!h||!/^[a-f0-9]{64}$/.test(h))throw new TypeError("未能核对原参评配置。");return [k,h] as const;})));
  return gainOptionsByHashes(input,hashes);
}
export function gainOptionsByHashes(input:GainInput,hashes:ReadonlyMap<string,string>):GainOption[]{
  const source=input.source,roster=new Map(source.roster.map(r=>[r.rowId,r])),metrics=new Map(source.metrics.map(c=>[c.id,c])),keys=new Set<string>();
  return source.readings.map(r=>{
    const row=roster.get(r.sourceRowId),m=metrics.get(r.columnId),key=JSON.stringify([r.sourceRowId,r.columnId,r.runId]);
    if(!row||!m||keys.has(key))throw new TypeError("原记录的稳定行、指标或测次不能唯一识别。");keys.add(key);
    const recipe=benchmarkParticipantKey(row.participant),bound=r.recipe===recipe&&row.participant.id===r.participantId,prior=input.originals.get(gainCell(row.rowId,m.id));
    const stamp=hashes.get(recipe);if(!stamp||!/^[a-f0-9]{64}$/.test(stamp))throw new TypeError("来源配置签名未核对。");
    return {key,record:{source:{...source.pin},row:row.rowId,column:m.id,run:r.runId,entrant:row.participant.id,recipe:stamp},
      name:row.name,caption:participantCaption(row)??row.name,participant:row.participant,value:r.value,original:prior?.observed,edited:prior?.handEdited??false,
      state:bound?r.state:"unbound",...(prior?.existingAssay?{existingAssay:{...prior.existingAssay}}:{}),metric:m.label,unit:m.unit,better:m.better,format:m.measure?.format,displaySuffix:m.displaySuffix};
  });
}
