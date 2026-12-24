import {participantLabelScope,participantViewFields} from "./participant-display";
import { benchmarkParticipantKey } from "./benchmark-participant";
import type { MatrixDraft } from "./matrix-document";
import type { RankingDataset } from "./ranking";
import { hasIdentityChange, manualSource } from "./score-measurement";
import type { FixedPin,FixedSource,FixedReading } from "./participant-fixed-side";

function pin(p:FixedPin,k:FixedPin["kind"]){
  if(p.kind!==k||!p.library||!p.id||!Number.isSafeInteger(p.version)||p.version<1)throw new TypeError("请先加入并保存来源作品的确切版本。");
}
export function fixedRankingSource(dataset:RankingDataset,source:FixedPin):FixedSource {
  pin(source,"ranking");
  const metrics:FixedSource["metrics"]=[{id:"score",label:dataset.metric,unit:"",...(dataset.studioPreview?.scoreSuffix?{displaySuffix:dataset.studioPreview.scoreSuffix}:{}),better:dataset.sortDirection==="asc"?"lower":"higher"}];
  const roster:FixedSource["roster"]=[],readings:FixedReading[]=[];
  for(const r of participantLabelScope(dataset.models)){
    const p=r.participant;
    if(!p||r.hidden)continue;
    if(!r.rowId)throw new TypeError("参评行缺少稳定行标识；请先核对并保存原稿。");
    roster.push({...participantViewFields(r),rowId:r.rowId,name:r.name,provider:r.provider,participant:p});
    for(const col of metrics){
      const value=r.score,old=r.originalMeasurement;
      const state=hasIdentityChange(r)?"unbound":value===null?"missing":"registered";
      const origin=state==="unbound"?"原测配置不符，本次不作比较":!old?"作者当前登记；未提供绑定原测":
        old.score!==value?"作者手改；不是原测":old.source===manualSource?"手动录入数据；未核验原实验":
        old.source==="用户导入数据"&&old.sourceUrl==="#"?"用户导入时的登记值；未核验原实验":"与绑定来源记录的值一致；未独立核验";
      readings.push({sourceRowId:r.rowId,runId:r.rowId,columnId:col.id,participantId:p.id,recipe:benchmarkParticipantKey(p),state,value,origin});
    }
  }
  return {pin:{...source},title:dataset.title,metrics,roster,readings};
}
export function fixedMatrixSource(draft:MatrixDraft,source:FixedPin):FixedSource {
  pin(source,"matrix");
  const {spec,rowIds,columnIds}=draft;
  if(spec.kind!=="matrix"||draft.boxTransfer||draft.intervalTransfer||draft.fixedSideOrigin||draft.gainOrigin||rowIds?.length!==spec.rows.length||columnIds?.length!==spec.measures.length)
    throw new TypeError("仅可使用已保存且有稳定行列标识的普通原值矩阵。");
  const metrics=spec.measures.flatMap((m,i)=>!m.role||m.role==="score"?[{id:columnIds[i],label:m.label,unit:m.unit??"",better:m.better,measure:{...m}}]:[]);
  const valid=new Set(metrics.map(m=>m.id)),roster:FixedSource["roster"]=[],readings:FixedReading[]=[];
  const all=participantLabelScope(spec.rows.map((r,i)=>({...r,rowId:rowIds[i]})));
  all.forEach((r,i)=>{
    const p=r.participant;
    if(!p||r.hidden)return;
    const rowId=rowIds[i],recipe=benchmarkParticipantKey(p);
    roster.push({...participantViewFields(r),rowId,name:r.name,provider:r.provider,group:r.group,participant:p});
    spec.measures.forEach((_,j)=>{
      if(!valid.has(columnIds[j]))return;
      const value=r.values[j],entered=draft.appearance.participation[j]?.includes(i)??true;
      readings.push({sourceRowId:rowId,runId:rowId,columnId:columnIds[j],participantId:p.id,recipe,value,
        state:!entered?"not-entered":value===null?"missing":"registered",origin:!entered?"原矩阵该列名单未纳入":"原矩阵单元格；不代替实测口径声明"});
    });
  });
  return {pin:{...source},title:spec.title,metrics,roster,readings};
}
