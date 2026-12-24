import type {BenchmarkParticipant,ParticipantMode} from "./benchmark-participant";
import {rankingPublicText} from "./ranking-publication-snapshot";
import {participantSettingView} from "./astra-standard-identity";

/** A public description, deliberately NOT a BenchmarkParticipant or a re-importable identity. */
export interface PublicMember {kind:"model"|"harness";name:string;role:string;version:string|null;effort:string|null;serviceTier:string|null}
export interface PublicComposition {mode:ParticipantMode;displayName:string;members:PublicMember[]}
export const compositionModeLabel={solo:"单项",sequence:"顺序协作",router:"路由协作",parallel:"并行协作"};
export const compositionJoin={solo:"",sequence:" → ",router:" ／ ",parallel:" ＋ "};
export function publicCompositionCaption(composition:PublicComposition,name:string){
  return compositionModeLabel[composition.mode]+(composition.displayName!==name?" · "+composition.displayName:"")+"："+composition.members.map(m=>
    [m.kind==="harness"?"Harness":"模型",m.name,m.role,m.version&&`版本 ${m.version}`,participantSettingView(m, "档位").caption,m.serviceTier&&`服务层 ${m.serviceTier}`].filter(Boolean).join(" · ")).join(compositionJoin[composition.mode]);
}
export const publicationIssue=():never=>{throw new TypeError("组合公开快照字段、名单或复算结果无效；不能作为已确认发布。");};
export function exactPublicationObject(x:unknown,keys:readonly string[]):x is Record<string,unknown>{
  return !!x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
}
export function publicationText(x:unknown,n:number){return typeof x==="string"?rankingPublicText(x,n):publicationIssue();}
const optionalText=(v:unknown,n:number)=>v===null?null:publicationText(v,n);
export function readPublicComposition(value:unknown):PublicComposition{
  if(!exactPublicationObject(value,["mode","displayName","members"])||!Array.isArray(value.members))return publicationIssue();
  const m=value.mode;if(m!=="solo"&&m!=="sequence"&&m!=="router"&&m!=="parallel"||value.members.length!==(m==="solo"?1:2))return publicationIssue();
  const members=Array.from(value.members,(row):PublicMember=>{
    if(!exactPublicationObject(row,["kind","name","role","version","effort","serviceTier"])||row.kind!=="model"&&row.kind!=="harness")return publicationIssue();
    return {kind:row.kind,name:publicationText(row.name,160),role:publicationText(row.role,64),
      version:optionalText(row.version,160),effort:optionalText(row.effort,80),serviceTier:optionalText(row.serviceTier,80)};
  });
  if(members.length===2&&members.every(x=>x.kind==="harness"))return publicationIssue();
  return {mode:m,displayName:publicationText(value.displayName,160),members};
}
/** Positive field projection only. Endpoint/configuration, catalog ID, entrant ID and member provider never enter this wire. */
export function projectPublicComposition(p:BenchmarkParticipant):PublicComposition{
  return readPublicComposition({mode:p.mode,displayName:p.displayName,members:p.members.map(m=>({
    kind:m.kind,name:m.name,role:m.role,version:m.version,effort:m.effort,serviceTier:m.serviceTier}))});
}
