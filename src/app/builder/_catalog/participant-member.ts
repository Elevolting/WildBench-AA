import type { BenchmarkMember } from "../../../shared/benchmark-participant";
import type { ModelPreset } from "../../../shared/catalog/model-preset-entries";
import { participantCatalogKind } from "../../../shared/catalog/model-library-filter";

export interface PickOrigin { category:string; effort:string|null }
export type CatalogSelect=(model:ModelPreset,origin?:PickOrigin)=>void;
/** Use the clicked section and concrete variant. A shared catalog ID can also label an unrelated evaluation record. */
export function selectedParticipantMember(card:ModelPreset,origin:PickOrigin|undefined):BenchmarkMember {
  const kind=origin && participantCatalogKind(origin.category);
  if(!kind||!origin||card.family)throw new TypeError("请选择模型或 Harness 实体库内的具体卡或档位；评测记录、软件平台及未选档位的家族不是成员。");
  return {kind,catalogId:card.id,name:card.name,provider:card.provider,role:"",version:card.details?.version?.trim()||null,endpoint:null,
    effort:origin.effort||null,serviceTier:null,configuration:null};
}

/** Source guidance for an active author form only. A dated directory observation is
 * not this member's recorded version or endpoint, and must never rewrite an old recipe. */
const archivedArgonNames=new Map([
  ["Google:gemini-4-argon","gemini-4-argon"],
  ["Google:Gemini 4 Argon (medium)","gemini 4 argon (medium)"],
  ["Google:Gemini 4 Argon (High)","gemini 4 argon (high)"],
]);
const ordinaryWonderNames=new Map([
  ["api-model:meta/muse-wonder","muse wonder"],
  ["Meta:Muse Wonder (high)","muse wonder (high)"],
  ["Meta:Muse Wonder (max)","muse wonder (max)"],
]);
export function participantSourceNotice(member:BenchmarkMember):string {
  if(member.kind!=="model")return "";
  const name=member.name.trim().toLowerCase().replace(/\s+/g," ");
  if(member.provider==="Google" && archivedArgonNames.get(member.catalogId)===name)
    return "来源提示（2026-12-23 核验）：原厂公告旧 gemini-4-argon 自 12/15 起，既有项目路由到 Carbon、新项目不可调用。保留旧稿历史身份；本次端点名称不能证明实际运行的是 Argon，不会自动改为 Carbon。";
  if(member.provider==="Meta" && ordinaryWonderNames.get(member.catalogId)===name)
    return "来源提示（2026-12-23 核验）：普通 Muse Wonder 的标准 API 是 muse-wonder-1.0；普通 max 不代表 Muse Wonder Full 订阅版。实际版本、端点与成绩仍按本次作者登记。";
  if(member.provider==="Meta" && member.catalogId==="Meta:Muse Wonder Full (max)" && name==="muse wonder full (max)")
    return "来源提示（2026-12-23 核验）：Muse Wonder Full 属于 Muse Code 订阅渠道，实际 API ID、运行构建和端点未核。不能用普通 muse-wonder-1.0 或普通 max 自动替代。";
  return "";
}
