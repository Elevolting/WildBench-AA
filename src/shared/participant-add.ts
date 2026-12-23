import { readBenchmarkParticipant, sameBenchmarkParticipant, type BenchmarkParticipant } from "./benchmark-participant";
import type { RankingDataset, RankedModel } from "./ranking";
import { RANKING_MODEL_LIMIT } from "./ranking-limits";
import { manualSource, retainMeasurement } from "./score-measurement";
import type { MatrixDraft } from "./matrix-document";

/** Authored in this operation, never populated with an old score, citation, or catalog run. */
export interface ParticipantAdd { rowId:string; participant:BenchmarkParticipant; score:number|null; enrolled:number[] }
function rowFor(step:ParticipantAdd) {
  if(!/^[a-z0-9_-]{1,80}$/i.test(step.rowId) || step.rowId===step.participant.id) throw new TypeError("参评行与配置须有独立稳定标识。");
  const participant=readBenchmarkParticipant(step.participant);
  const providers=[...new Set(participant.members.map(m=>m.provider))];
  const provider=providers.length===1?providers[0]:"多厂商组合", name=participant.displayName;
  if(name.length>120||provider.length>60)throw new TypeError("当前作品的行名称最多120字、单一厂商最多60字；不会截断原文。");
  return {name,provider,participant,publicApi:null};
}
export function appendRankingParticipant(d:RankingDataset,step:ParticipantAdd):RankingDataset {
  const {rowId,score}=step,fields=rowFor(step);
  if(score===null||!Number.isFinite(score)||Math.abs(score)>1e9||step.enrolled.length)throw new TypeError("请输入单榜实际分数（0 有效）；缺分不能以零代替。");
  if(d.models.some(r=>r.rowId===rowId||r.participant?.id===fields.participant.id))throw new TypeError("参评配置或行标识已存在，请先核对原添加结果。");
  if(d.models.length>=RANKING_MODEL_LIMIT)throw new RangeError("单榜行数已达上限。");
  const row=retainMeasurement({...fields,rowId,score,cost:null,featured:true},manualSource,"#");
  return {...d,models:[...d.models,row]};
}
export function confirmsRankingParticipant(row:RankedModel|undefined,step:ParticipantAdd):boolean {
  return !!row && row.rowId===step.rowId && row.score===step.score && row.cost===null &&
    sameBenchmarkParticipant(row.participant,step.participant) && row.originalMeasurement?.source===manualSource &&
    row.originalMeasurement.sourceUrl==="#" && row.originalMeasurement.score===step.score &&
    sameBenchmarkParticipant(row.originalMeasurement.participant,step.participant);
}
export function appendMatrixParticipant(d:MatrixDraft,step:ParticipantAdd):MatrixDraft {
  const fields=rowFor(step),{rowId,enrolled}=step,n=d.spec.measures.length,old=d.spec.rows;
  if(d.spec.kind!=="matrix"||d.boxTransfer||d.intervalTransfer||!d.rowIds||d.rowIds.length!==old.length||new Set(d.rowIds).size!==old.length)throw new TypeError("只可向已有稳定行标识的普通矩阵添加参评配置，请先将矩阵保存到已加入的工作库。");
  if(old.length>=200)throw new RangeError("普通矩阵最多200行。");
  if(d.rowIds.includes(rowId)||old.some(r=>r.participant?.id===fields.participant.id))throw new TypeError("参评配置或行标识已存在，请核对原添加结果。");
  if(step.score!==null||new Set(enrolled).size!==enrolled.length||Array.from(enrolled).some(i=>!Number.isSafeInteger(i)||i<0||i>=n))throw new TypeError("新增矩阵行只登记参评范围；各项原值均从缺测开始。");
  const participation={...d.appearance.participation},indices=old.map((_,i)=>i);
  for(let j=0;j<n;j++){
    const before=participation[j],included=enrolled.includes(j);
    if(before===undefined){if(!included)participation[j]=indices.slice();}
    else if(included)participation[j]=[...before,old.length];
  }
  return {...d,rowIds:[...d.rowIds,rowId],spec:{...d.spec,rows:[...old,{...fields,group:fields.provider,values:d.spec.measures.map(()=>null)}]},
    appearance:{...d.appearance,participation}};
}
