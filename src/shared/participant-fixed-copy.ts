import {benchmarkParticipantKey} from "./benchmark-participant";
import {fixedSideRows,type FixedSelection,type FixedSource} from "./participant-fixed-side";
import {readFixedOrigin,type FixedOrigin} from "./participant-fixed-origin";
import {defaultMatrixAppearance,type MatrixDraft} from "./matrix-document";
import {defaultMatrixPresentation} from "./matrix-presentation";
export function fixedCopyIntent(source:FixedSource,selection:FixedSelection,title:string){
  if(!title||title!==title.trim()||title.length>100||/\p{Cc}/u.test(title))throw new TypeError("请填写不超过100字的新作品标题。");
  const rows=fixedSideRows(source,selection);
  if(!rows.length||rows.length>200||rows.some(r=>r.state==="choose-run"||r.state==="unbound"))throw new TypeError("请选择每条重复记录的实际来源；原测不绑定或超过200个组合时不能新建。");
  // Stable original roster order; omit redundant explicit picks of the sole record.
  const choice:FixedSelection={anchorRowId:selection.anchorRowId,slot:selection.slot,columnId:selection.columnId,picks:rows.flatMap(r=>
    r.records.length>1&&r.selected?[{participantId:r.entrant.participant.id,sourceRowId:r.selected.sourceRowId,runId:r.selected.runId}]:[])};
  const p=source.pin;
  return {rows,choice,input:JSON.stringify(["wildbench-fixed-side-v1",p.library,p.kind,p.id,p.version,choice,title])};
}
export function fixedCopyTokens(digest:string){
  if(!/^[0-9a-f]{64}$/.test(digest))throw new TypeError("不能核对固定侧作品标识。");
  return {id:"fixed-"+digest,operationId:"fixed-create-"+digest};
}
export function projectFixedCopy(source:FixedSource,selection:FixedSelection,title:string,digest:string,recipeHashes:ReadonlyMap<string,string>):MatrixDraft{
  fixedCopyTokens(digest);
  const {rows,choice}=fixedCopyIntent(source,selection,title),m=source.metrics.find(c=>c.id===choice.columnId)!;
  if(m.measure?.comparisonGroup||m.measure?.componentOf)throw new TypeError("关联分量须保留原表定义，不能冒充独立原指标。");
  const measure=m.measure?{...m.measure}:{label:m.label,format:"number" as const,better:m.better,scale:"linear" as const,reversed:false};
  const prefix="fc-"+digest.slice(0,24)+"-",copyColumn=prefix+"c",ids=rows.map((_,i)=>prefix+"r"+i);
  if(source.metrics.some(c=>c.id===copyColumn)||source.roster.some(r=>ids.includes(r.rowId)))throw new TypeError("目标行列标识与来源冲突。");
  const originals=rows.map(r=>source.roster.find(a=>a.rowId===r.selected?.sourceRowId)??r.entrant);
  if(originals.some(r=>r.name.length>120||(r.provider?.length??0)>60))throw new TypeError("原行名称或厂商超过矩阵可保真范围；请先核对，不能截断后另存。");
  const origin=readFixedOrigin({schema:1,source:source.pin,choice,originalTitle:title,copyColumn,basis:{label:measure.label,unit:m.unit||null,format:measure.format,better:measure.better,scale:measure.scale,reversed:measure.reversed,displaySuffix:m.displaySuffix??null},rows:rows.map((r,i)=>({
    copyRow:ids[i],rosterRow:r.entrant.rowId,sourceRow:r.selected?.sourceRowId??null,run:r.selected?.runId??null,
    participantId:r.entrant.participant.id,recipeDigest:recipeHashes.get(benchmarkParticipantKey(r.entrant.participant)),state:r.state,originalValue:r.selected?.value??null}))} satisfies Omit<FixedOrigin,"rows">&{rows:unknown[]});
  return {spec:{kind:"matrix",title,description:"固定相同位置、角色及配方的一侧，对照真实来源原值；副本修改不回写来源。",source:"已选版本的原登记值（非增益、非官方验证）",referenceUrl:"#",
    measures:[measure],rows:originals.map((r,i)=>({name:r.name,provider:r.provider??"组合",group:r.group??"固定侧组合",participant:r.participant,values:[origin.rows[i].originalValue]}))},
    presetId:"fixed-side-comparison",weights:[100],sortByWeighted:false,completeOnly:false,rowIds:ids,columnIds:[copyColumn],
    appearance:{...defaultMatrixAppearance,...(m.displaySuffix?.trim()?{columnUnitLabels:{[copyColumn]:m.displaySuffix.trim()}}:{}),participation:{0:rows.flatMap((r,i)=>r.state==="not-entered"||r.state==="no-source"?[]:[i])}},
    presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]},fixedSideOrigin:origin};
}
