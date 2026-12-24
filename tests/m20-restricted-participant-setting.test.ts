import {test} from "node:test";
import assert from "node:assert/strict";
import {MODEL_CATEGORIES} from "../src/shared/catalog/model-preset-catalog";
import {selectedParticipantMember} from "../src/app/builder/_catalog/participant-member";
import {participantSettingView} from "../src/shared/astra-standard-identity";
import {participantBrief,participantCaption,participantCompact} from "../src/shared/participant-display";
import {readBenchmarkParticipant,benchmarkParticipantKey} from "../src/shared/benchmark-participant";
import {appendRankingParticipant} from "../src/shared/participant-add";
import {readDataset} from "../src/shared/ranking";
import {projectCombinationRanking} from "../src/shared/participant-ranking-publication";
import {publicCompositionCaption} from "../src/app/builder/studio/matrix-public-combination-roster";
import {astraComparison} from "../src/shared/catalog/ranking-snapshot-data";

test("fixed or tool-only scopes qualify author input and output without mutating recipe, zero or public wire",()=>{
 const catalog=MODEL_CATEGORIES.find(c=>c.id==="language")!.models;
 for(const [id,effort,notice,brief] of [
   ["Amazon:Amazon Ergo","max",/固定推理/,/固定/],
   ["Z AI:GLM-5.4","low",/ZCode 工具档位范围/,/工具未核/],
 ] as const){
   const card=catalog.find(c=>c.id===id)!;
   const member={...selectedParticipantMember(card.family?.base??card,{category:"language",effort:null}),effort,role:"生成",endpoint:"PRIVATE-ENDPOINT",configuration:"PRIVATE-CONFIG"};
   const p=readBenchmarkParticipant({schema:1,id:"synthetic-setting",displayName:"同名组合",mode:"solo",members:[member]});
   const raw=JSON.stringify(p),key=benchmarkParticipantKey(p);
   const view=participantSettingView(member,"推理档位");
   assert.match(view.fieldTitle,/作者登记/);assert.ok(view.notice);
   assert.match(view.caption??"",notice);assert.match(view.caption??"",new RegExp(effort));
   const board=appendRankingParticipant({...astraComparison,models:[]},{rowId:"synthetic-row",participant:p,score:0,enrolled:[]});
   const cold=readDataset(JSON.stringify(board)),row=cold.models[0];
   assert.equal(row.score,0);assert.equal(JSON.stringify(row.participant),raw);
   assert.equal(benchmarkParticipantKey(row.participant!),key);
   assert.match(participantCaption(row)!,notice);
   assert.match(participantBrief(row),notice);assert.match(participantCompact(row),brief);
   const published=projectCombinationRanking(JSON.parse(JSON.stringify({dataset:cold})),true);
   assert.equal(published.rows[0].value,0);
   assert.equal(published.rows[0].composition!.members[0].effort,effort);
   const caption=publicCompositionCaption(published.rows[0].composition!,row.name);
   assert.match(caption,notice);assert.match(caption,/按名称提示，身份未核/);
   assert.doesNotMatch(JSON.stringify(published),/PRIVATE-|Amazon:Amazon Ergo|Z AI:GLM-5.4/);
   assert.equal(participantSettingView({...member,catalogId:"custom:same-name"},"档位").fieldTitle,"档位");
   assert.equal(participantSettingView({...member,provider:"其他机构"},"档位").fieldTitle,"档位");
 }
});

test("two-member compact axes retain the fixed or tool scope and raw setting in both orders",()=>{
 const catalog=MODEL_CATEGORIES.find(c=>c.id==="language")!.models;
 const harness=MODEL_CATEGORIES.flatMap(c=>c.models).find(m=>m.id==="OpenAI:Codex")!;
 const peer={...selectedParticipantMember(harness,{category:"harness",effort:null}),role:"运行"};
 const known=[["Amazon:Amazon Ergo","max","固定参max"],["Z AI:GLM-5.4","low","工具未核参low"]] as const;
 const models=known.map(([id,effort])=>{
   const card=catalog.find(c=>c.id===id)!;
   return {...selectedParticipantMember(card.family?.base??card,{category:"language",effort:null}),effort,role:"生成"};
 });
 for(const [i,m] of models.entries())for(const reverse of [false,true]){
   const p=readBenchmarkParticipant({schema:1,id:"synthetic-order",displayName:"synthetic combo",mode:"sequence",members:reverse?[peer,m]:[m,peer]});
   const label=participantCompact({name:p.displayName,participant:p});
   assert.ok(label.includes((reverse?"2:":"1:")+known[i][2]),label);
   assert.ok(Array.from(label).length<=31);
 }
 const p=readBenchmarkParticipant({schema:1,id:"synthetic-double",displayName:"synthetic combo",mode:"sequence",members:models});
 const both=participantCompact({name:p.displayName,participant:p});
 assert.match(both,/1:固定参max.*2:工具未核参low/);
});
