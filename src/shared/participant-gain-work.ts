import {participantCaption,participantLabelScope} from "./participant-display";
import {benchmarkParticipantKey} from "./benchmark-participant";
import {gainBetween,gainProblemText,type GainOption} from "./participant-gain";
import {readGainSheet,writeGainSheet,type GainSheet} from "./participant-gain-file";
import {gainOptionsByHashes,type GainInput} from "./participant-gain-source";
import {readGainOrigin} from "./participant-gain-origin";
import {defaultMatrixAppearance,type MatrixDraft} from "./matrix-document";
import {defaultMatrixPresentation} from "./matrix-presentation";
export function gainWorkIntent(input:GainInput,sheet:GainSheet,hashes:ReadonlyMap<string,string>){
  const options=gainOptionsByHashes(input,hashes),wire=writeGainSheet(sheet,options),review=readGainSheet(wire,options);
  if(review.result.kind!=="delta")throw new TypeError(gainProblemText(review.result.reason)+" 不创建增益作品。");
  return {review,wire,input:JSON.stringify(["wildbench-measured-gain-v1",JSON.parse(wire)])};
}
const copiedFormat=(unit:string)=>unit==="%"?"percent" as const:"number" as const;
export function gainWorkTokens(digest:string){if(!/^[a-f0-9]{64}$/.test(digest))throw new TypeError("未能识别增益新作意图。");return {id:"gain-"+digest,operationId:"gain-create-"+digest};}
export function projectGainWork(input:GainInput,sheet:GainSheet,digest:string,hashes:ReadonlyMap<string,string>):MatrixDraft{
  const {review}=gainWorkIntent(input,sheet,hashes),{id}=gainWorkTokens(digest),p="gc-"+digest.slice(0,24)+"-";
  const origin=readGainOrigin({schema:1,copyId:id,originalTitle:sheet.title,copyRows:[p+"base",p+"combo"],copyColumn:p+"metric",baseline:review.baseline,combination:review.combination});
  const {assay}=review.baseline,rows=[review.left,review.right].map((o,i)=>{
    const row=input.source.roster.find(r=>r.rowId===o.record.row);
    if(!row||row.name.length>120||(row.provider?.length??0)>60||origin.copyRows.includes(row.rowId))throw new TypeError("来源行不能按原值完整保留，未创建。");
    return {name:row.name,provider:row.provider??"作者登记",group:row.group??(i?"组合":"单项"),participant:row.participant,values:[o.value]};
  });
  if(input.source.metrics.some(m=>m.id===origin.copyColumn)||assay.metric.length>60||assay.unit.length>32)throw new TypeError("原指标、单位或行列标识超出本矩阵可保真范围，不会截断。");
  return {spec:{kind:"matrix",title:sheet.title,description:"两条实际来源记录：组合减单项，不推断成员贡献。修改副本不会变成新实测。",source:"作者逐项声明口径，未经独立测量核验",referenceUrl:"#",
    rows,measures:[{label:assay.metric,format:copiedFormat(assay.unit),better:assay.better,unit:assay.unit,scale:"linear",reversed:false}]},
    weights:[100],sortByWeighted:false,completeOnly:false,presetId:"participant-measured-gain",rowIds:[...origin.copyRows],columnIds:[origin.copyColumn],
    appearance:{...defaultMatrixAppearance,participation:{0:[0,1]}},presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]},gainOrigin:origin};
}
/** Use the current editable copy's actual row identity, value and roster; never just print the frozen difference. */
export function currentGainWork(draft:MatrixDraft,hashes:ReadonlyMap<string,string>){
  const o=draft.gainOrigin;if(!o)return undefined;
  const j=draft.columnIds?.indexOf(o.copyColumn)??-1,m=draft.spec.measures[j];
  const labels=participantLabelScope(draft.spec.rows.map((row,i)=>({...row,rowId:draft.rowIds?.[i]})));
  const opt=(index:0|1):GainOption|undefined=>{
    const i=draft.rowIds?.indexOf(o.copyRows[index])??-1,r=draft.spec.rows[i],c=index?o.combination:o.baseline;
    if(!r||r.hidden||!m||!r.participant||j<0)return;
    const h=hashes.get(benchmarkParticipantKey(r.participant));if(!h)return;
    return {key:o.copyRows[index],record:{...c.record,entrant:r.participant.id,recipe:h},value:r.values[j],original:c.record.value,
      state:draft.appearance.participation[j]?.includes(i)===false?"not-entered":r.values[j]===null?"missing":
        r.participant.id!==c.record.entrant||h!==c.record.recipe?"unbound":"registered",edited:false,
      name:r.name,caption:participantCaption(labels[i])??r.name,participant:r.participant,metric:m.label,unit:m.unit??"",format:m.format,better:m.better};
  };
  const left=opt(0),right=opt(1);
  // A v6 copy begins with an explicit registered unit. Removing it is not consent to reuse the frozen unit.
  const copyMeasureChanged=Boolean(m&&((m.role??"score")!=="score"||m.comparisonGroup!==undefined||m.componentOf!==undefined||m.format!==copiedFormat(o.baseline.assay.unit)));
  const result=copyMeasureChanged?{kind:"blocked" as const,reason:"measurement-kind" as const}:
    m&&(m.unit??"")!==o.baseline.assay.unit?{kind:"blocked" as const,reason:"unit" as const}:gainBetween(left,right,o.baseline,o.combination);
  return {origin:o,left,right,result,copyMeasureChanged};
}
