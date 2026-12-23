import {assertRegisteredMeasureUnit} from "./matrix-import";
import type {BenchmarkMember,BenchmarkParticipant} from "./benchmark-participant";
import type {FixedPin} from "./participant-fixed-side";
import {sameFixedPin} from "./participant-fixed-side";

/** A reference to one actually stored reading, not an entrant/name lookup. The opaque recipe digest
 * keeps local endpoints/settings out of reproducible comparison files. No external references are fetched. */
export interface GainRecordKey {source:FixedPin;row:string;column:string;run:string;entrant:string;recipe:string;value:number}
export type ExistingGainAssay=Partial<Pick<GainAssay,"benchmark"|"version"|"taskSet"|"sampleCount"|"samples">>;
export interface GainOption {
  key:string; record:Omit<GainRecordKey,"value">; value:number|null; original:number|null|undefined;
  state:"registered"|"unbound"|"missing"|"not-entered"; edited:boolean; name:string;caption:string;participant:BenchmarkParticipant;
  existingAssay?:ExistingGainAssay;metric:string;unit:string;displaySuffix?:string;better:"higher"|"lower";format?:string;
}
export type GainQuantity="score"|"cost"|"time";
export interface GainAssay {
  benchmark:string;version:string;split:string;taskSet:string;samples:string;sampleCount:number;
  metric:string;unit:string;better:"higher"|"lower";aggregation:string;protocol:string;quantity:GainQuantity;
}
export interface GainClaim {
  level:"author";record:GainRecordKey;assay:GainAssay;measurementRef:string;
  scope:"result"|"all-actual-calls"|"end-to-end"|"partial"|"unspecified";
}
export const gainAssayFields=["benchmark","version","split","taskSet","samples","sampleCount","metric","unit","better","aggregation","protocol","quantity"] as const;
const text=(x:unknown,n=240):x is string=>typeof x==="string"&&x.length>0&&x.length<=n&&x===x.trim()&&!/\p{Cc}/u.test(x);
const id=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const exact=(o:unknown,keys:readonly string[]):o is Record<string,unknown>=>!!o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const bad=()=>new TypeError("须逐项登记本次真实原记录和完整口径；不会从网址、同名模型或样本数猜测。");
export function readGainClaim(raw:unknown):GainClaim{
  if(!exact(raw,["level","record","assay","measurementRef","scope"])||raw.level!=="author"||!text(raw.measurementRef,512)||
    !["result","all-actual-calls","end-to-end","partial","unspecified"].some(x=>x===raw.scope))throw bad();
  const a=raw.assay,r=raw.record;
  if(!exact(a,gainAssayFields)||!text(a.benchmark)||!text(a.version)||!text(a.split)||!text(a.taskSet)||!text(a.samples)||
    !Number.isSafeInteger(a.sampleCount)||Number(a.sampleCount)<1||!text(a.metric)||!text(a.unit)||!text(a.aggregation)||!text(a.protocol)||
    a.better!=="higher"&&a.better!=="lower"||a.quantity!=="score"&&a.quantity!=="cost"&&a.quantity!=="time")throw bad();
  if(!exact(r,["source","row","column","run","entrant","recipe","value"])||!text(r.row)||!text(r.column)||!text(r.run)||!text(r.entrant)||
    typeof r.recipe!=="string"||!/^[a-f0-9]{64}$/.test(r.recipe)||typeof r.value!=="number"||!Number.isFinite(r.value))throw bad();
  const p=r.source;
  if(!exact(p,["library","id","kind","version"])||!id(p.library)||!id(p.id)||p.kind!=="ranking"&&p.kind!=="matrix"||
    typeof p.version!=="number"||!Number.isSafeInteger(p.version)||p.version<1)throw bad();
  return {level:"author",record:{source:{library:p.library,id:p.id,kind:p.kind,version:p.version},row:r.row,column:r.column,run:r.run,entrant:r.entrant,recipe:r.recipe,value:r.value},
    assay:{benchmark:a.benchmark,version:a.version,split:a.split,taskSet:a.taskSet,samples:a.samples,sampleCount:Number(a.sampleCount),metric:a.metric,unit:a.unit,better:a.better,aggregation:a.aggregation,protocol:a.protocol,quantity:a.quantity},
    measurementRef:raw.measurementRef,scope:raw.scope as GainClaim["scope"]};
}
function memberKey(m:BenchmarkMember){return JSON.stringify([m.kind,m.catalogId,m.version,m.endpoint,m.effort,m.serviceTier,m.configuration]);}
export type GainProblem="select"|"unbound"|"missing"|"not-entered"|"edited"|"undeclared"|"record"|"member"|"unit"|"measurement-kind"|"cost-coverage"|"time-window"|"same-reading"|"value"|`assay:${typeof gainAssayFields[number]}`|`original:${keyof ExistingGainAssay}`;
export interface GainResult {kind:"delta";level:"author";baseline:number;combination:number;delta:number;unit:string;relativePercent:number|null;judgement:"better"|"worse"|"equal";better:"higher"|"lower"}
export type GainOutcome=GainResult|{kind:"blocked";reason:GainProblem};
export const gainFieldNames:Record<typeof gainAssayFields[number],string>={benchmark:"基准名称",version:"基准版本",split:"分区",taskSet:"任务集范围",samples:"样本集合标识",sampleCount:"样本数",metric:"指标",unit:"单位",better:"优劣方向",aggregation:"汇总方式",protocol:"测量协议",quantity:"指标类别"};
export function gainProblemText(r:GainProblem){
  if(r.startsWith("original:"))return "作者声明与这条原记录已登记的"+gainFieldNames[r.slice(9) as keyof ExistingGainAssay]+"不符。";
  if(r.startsWith("assay:"))return "两条原记录的"+gainFieldNames[r.slice(6) as keyof typeof gainFieldNames]+"不同。";
  const reasons:Record<Exclude<GainProblem,`assay:${string}`|`original:${string}`>,string>={select:"请分别选择确切的单项与组合原记录；不自动取最大、最新或平均。",unbound:"参评配置与来源原记录不符。",missing:"存在缺测，没有两条真实数值。","not-entered":"原指标名单未纳入该行，不等于零。",edited:"当前值与绑定原测不同或已标手改，不能以现值冒充原测。",undeclared:"缺少逐条完整的测量口径；旧引用、相同链接或相同样本数不是证明。",record:"声明的原库／作品／版本、行列、测次、配置或原数与当前记录不符。",member:"应选择一个单项与包含同一实际成员及同档位配置的双成员组合，而非两单项PK。",unit:"所填指标、方向或计量单位与原指标登记不符。","measurement-kind":"须正确登记指标类别；不能把成本、时间或日期当作普通得分。","cost-coverage":"成本须同币种、同分母，并逐条确认包括全部实际调用。","time-window":"时间须同单位且逐条确认从任务开始至最终响应；不以阶段时间相加冒充。","same-reading":"两端不能指向同一条原记录。",value:"差值超出可表达范围；保留原始数。"};
  return reasons[r as keyof typeof reasons];
}
const money=/^(?:USD|EUR|CNY|RMB|JPY|GBP|CAD|AUD|CHF|HKD|SGD|KRW|INR|[$€£￥¥])(?:\/|$)/,currency=/^[A-Z]{3}\/[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u;
const duration=/^(?:ms|s|sec|min|h|毫秒|秒|分钟|小时)(?:\/[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63})?$/u;
function evidenceIssue(o:GainOption,c:GainClaim):GainProblem|undefined{
  const r=c.record,a=c.assay,active=o.record;
  if(!sameFixedPin(r.source,active.source)||r.row!==active.row||r.column!==active.column||r.run!==active.run||
    r.entrant!==active.entrant||r.recipe!==active.recipe||r.value!==o.value)return "record";
  for(const f of ["benchmark","version","taskSet","sampleCount","samples"] as const)if(o.existingAssay?.[f]!==undefined&&o.existingAssay[f]!==a[f])return `original:${f}`;
  try{assertRegisteredMeasureUnit(o.metric,a.unit);if(o.displaySuffix?.trim())assertRegisteredMeasureUnit(o.displaySuffix.trim(),a.unit);}catch{return "unit";}
  if(a.metric!==o.metric||a.better!==o.better||o.unit&&a.unit!==o.unit)return "unit";
  if(o.format==="date"||o.format==="usd"&&a.quantity!=="cost"||o.format==="percent"&&a.unit!=="%"||
    (money.test(a.unit)||/成本|价格|费用|\b(?:cost|price)\b/iu.test(o.metric))&&a.quantity!=="cost"||
    (duration.test(a.unit)||/耗时|用时|时长|\b(?:latency|duration)\b/iu.test(o.metric))&&a.quantity!=="time")return "measurement-kind";
  if(a.quantity==="cost"&&(!currency.test(a.unit)||c.scope!=="all-actual-calls"||r.value<0))return "cost-coverage";
  if(a.quantity==="time"&&(!duration.test(a.unit)||c.scope!=="end-to-end"||r.value<0))return "time-window";
  if(a.quantity==="score"&&c.scope!=="result")return "measurement-kind";
}
export function gainBetween(base?:GainOption,combo?:GainOption,left?:GainClaim,right?:GainClaim):GainOutcome{
  const block=(reason:GainProblem):GainOutcome=>({kind:"blocked",reason});
  if(!base||!combo)return block("select");
  if(!sameFixedPin(base.record.source,combo.record.source))return block("record");
  for(const row of [base,combo]){
    if(row.record.entrant!==row.participant.id)return block("unbound");
    if(row.state==="not-entered")return block("not-entered");
    if(row.state==="unbound")return block("unbound");
    if(row.state==="missing"||row.value===null)return block("missing");
    if(row.edited||row.original!==undefined&&row.original!==row.value)return block("edited");
  }
  if(base.participant.mode!=="solo"||base.participant.members.length!==1||combo.participant.mode==="solo"||combo.participant.members.length!==2||
    !combo.participant.members.some(m=>memberKey(m)===memberKey(base.participant.members[0])))return block("member");
  if(base.key===combo.key&&sameFixedPin(base.record.source,combo.record.source))return block("same-reading");
  if(!left||!right)return block("undeclared");
  // Only author declarations are deserialized. No claim in an imported file can award itself independent verification.
  const a=readGainClaim(left),b=readGainClaim(right),issue=evidenceIssue(base,a)??evidenceIssue(combo,b);if(issue)return block(issue);
  for(const f of gainAssayFields)if(a.assay[f]!==b.assay[f])return block(`assay:${f}`);
  const x=base.value!,y=combo.value!,delta=y-x;
  if(!Number.isFinite(delta))return block("value");
  const ratio=x>0?(delta/x)*100:null,better=a.assay.better;
  return {kind:"delta",level:"author",baseline:x,combination:y,delta:delta===0?0:delta,unit:a.assay.unit==="%"?"百分点":a.assay.unit,
    relativePercent:ratio!==null&&Number.isFinite(ratio)?(ratio===0?0:ratio):null,judgement:delta===0?"equal":(delta>0)===(better==="higher")?"better":"worse",better};
}
