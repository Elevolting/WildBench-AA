import {benchmarkParticipantKey} from "../../../shared/benchmark-participant";
import {gainWorkIntent,gainWorkTokens,projectGainWork} from "../../../shared/participant-gain-work";
import {gainWorkSource} from "../../../shared/participant-gain-work-source";
import type {GainInput} from "../../../shared/participant-gain-source";
import type {GainSheet} from "../../../shared/participant-gain-file";
import {normalizeDocument} from "../../../shared/work-items";
import {serializeMatrixFile} from "../../../shared/matrix-document";
import {workRoute,type WorkSnapshot} from "../../../shared/work-library";
import {fixedCreateBrowserIO,preparePinnedAnalysisCreate,type FixedCreateIO} from "./create-fixed-side-matrix";
import {workClient,request} from "./work-client";
import type {GainTarget} from "./participant-gain-target";
export async function prepareGainMatrixCreate(target:GainTarget,sheet:GainSheet,open:()=>boolean,io:FixedCreateIO=fixedCreateBrowserIO){
  const p=target.input.source.pin,owner=io.owner(p);
  const checkView=()=>{if(!owner()||!open())throw new Error("工作库或增益操作已切换，未提交新动作。");},check=()=>{checkView();if(!target.current())throw new Error("已确认的来源已变化，请重新选择。");};
  async function hashes(v:GainInput){const unique=[...new Set(v.source.roster.map(r=>benchmarkParticipantKey(r.participant)))];return new Map(await Promise.all(unique.map(async k=>{
    const h=await io.digest(k);if(!h)throw new TypeError("无法核对配置。");return [k,h] as const;})));}
  check();const h=await hashes(target.input);check();const intent=gainWorkIntent(target.input,sheet,h),seed=await io.digest(intent.input);check();
  const {id,operationId}=gainWorkTokens(seed??""),canonical={title:intent.review.title,baseline:intent.review.baseline,combination:intent.review.combination};
  const document=(v:GainInput,h:ReadonlyMap<string,string>)=>normalizeDocument("matrix",serializeMatrixFile(projectGainWork(v,canonical,seed!,h)));
  const expected=document(target.input,h),marker="wildbench.measured-gain-new.v1:"+p.library+":"+id;
  return preparePinnedAnalysisCreate({p,id,operationId,marker,expected,checkView,check,
    sourceDocument:async()=>{const original=p.kind==="ranking"?await request<WorkSnapshot>(workRoute+"/"+encodeURIComponent(p.id)):await workClient.read(p.id);
      check();if(original.id!==p.id||original.version!==p.version)throw new Error("来源版本已变化，未创建。");
      const input=gainWorkSource(p,original.body as unknown as Record<string,unknown>),sig=await hashes(input);check();return document(input,sig);}
  },io);
}
