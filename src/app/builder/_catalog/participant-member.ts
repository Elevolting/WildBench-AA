import type { BenchmarkMember } from "../../../shared/benchmark-participant";
import type { ModelPreset } from "../model-preset-entries";
import { participantCatalogKind } from "./model-library-filter";

export interface PickOrigin { category:string; effort:string|null }
export type CatalogSelect=(model:ModelPreset,origin?:PickOrigin)=>void;
/** Use the clicked section and concrete variant. A shared catalog ID can also label an unrelated evaluation record. */
export function selectedParticipantMember(card:ModelPreset,origin:PickOrigin|undefined):BenchmarkMember {
  const kind=origin && participantCatalogKind(origin.category);
  if(!kind||!origin||card.family)throw new TypeError("请选择模型或 Harness 实体库内的具体卡或档位；评测记录、软件平台及未选档位的家族不是成员。");
  return {kind,catalogId:card.id,name:card.name,provider:card.provider,role:"",version:card.details?.version?.trim()||null,endpoint:null,
    effort:origin.effort||null,serviceTier:null,configuration:null};
}
