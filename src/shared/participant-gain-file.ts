import {gainBetween,readGainClaim,type GainClaim,type GainOption} from "./participant-gain";
import {sameFixedPin} from "./participant-fixed-side";

export interface GainSheet {title:string; baseline:GainClaim; combination:GainClaim}
export function readGainSheet(text:string,options:readonly GainOption[]){
  if(!text||text.length>120000)throw new TypeError("增益声明文件须在 120000 字符以内。");
  const v:unknown=JSON.parse(text);if(!v||typeof v!=="object"||Array.isArray(v))throw new TypeError("不是增益声明文件。");
  const o=v as Record<string,unknown>,keys=["type","version","title","baseline","combination"];
  if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k))||o.type!=="wildbench-gain-declarations"||o.version!==1||
      typeof o.title!=="string"||!o.title||o.title!==o.title.trim()||o.title.length>120||/\p{Cc}/u.test(o.title))throw new TypeError("不是有效的 v1 增益声明文件。");
  const baseline=readGainClaim(o.baseline),combination=readGainClaim(o.combination);
  const find=(c:GainClaim)=>options.find(r=>sameFixedPin(r.record.source,c.record.source)&&r.record.row===c.record.row&&r.record.column===c.record.column&&r.record.run===c.record.run&&r.record.entrant===c.record.entrant&&r.record.recipe===c.record.recipe&&r.value===c.record.value);
  const left=find(baseline),right=find(combination);if(!left||!right)throw new TypeError("声明不属于目前的原库、作品版本或原记录；不会转接其他成绩。");
  const result=gainBetween(left,right,baseline,combination);
  return {title:o.title,baseline,combination,left,right,result};
}
export function writeGainSheet(sheet:GainSheet,options:readonly GainOption[]):string{
  const out=JSON.stringify({type:"wildbench-gain-declarations",version:1,title:sheet.title,baseline:sheet.baseline,combination:sheet.combination},null,2);
  readGainSheet(out,options);return out;
}
