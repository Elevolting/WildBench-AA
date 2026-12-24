import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {MODEL_CATEGORIES} from "../src/shared/catalog/model-preset-catalog";
import {selectedParticipantMember} from "../src/app/builder/_catalog/participant-member";
import {publicCompositionCaption} from "../src/app/builder/studio/matrix-public-combination-roster";
import {readBenchmarkParticipant,benchmarkParticipantKey} from "../src/shared/benchmark-participant";
import {participantSettingView} from "../src/shared/astra-standard-identity";
import {participantBrief,participantCaption,participantCompact,participantLabelScope} from "../src/shared/participant-display";
import {projectPublicComposition,readPublicComposition} from "../src/shared/public-participant";
import {appendRankingParticipant} from "../src/shared/participant-add";
import {readDataset} from "../src/shared/ranking";
import {projectCombinationRanking} from "../src/shared/participant-ranking-publication";
import {astraComparison} from "../src/shared/catalog/ranking-snapshot-data";

const family=MODEL_CATEGORIES.find(s=>s.id==="language")!.models.find(m=>m.id==="effort-family:openai/gpt 6.3 astra")!;
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const member=(effort:string)=>({...selectedParticipantMember(family.family!.variants.find(v=>v.id.endsWith("-"+effort))!,{category:"language",effort}),role:"生成"});
test("actual catalogue member changes its field/caption only, never schema-1 bytes, identity or public wire",()=>{
  for(const [effort,source,recipe,wire] of [
    ["max","f6876aa46c08fb546571adb06e7930bb5e85e0295116cf22204a5583bc1fe8e4","acf2c962920fdc159d2c4b0af02924fd7adef9dd2df3f94b851a4649b1d047c2","a2a697d7374aa94f31692fe55da5c93474b0cbd648cb01f2bd270445ba51d72a"],
    ["persistent","ccc93ed6a7f04d411415a0a36ab35bf5be2d0cb9bf8cf4edaa4d1f252cd04e13","884d26783706bce20ea1d0830efba3dc45c3b5fd839ae4767282dfb99303cf3e","178f46938fd1ed662d8aeff50b445bdc5ac8a6b1134f16c6b606ed8970ca3714"]]){
    const m=member(effort),p=readBenchmarkParticipant({schema:1,id:"synthetic-config",displayName:"测试配置",mode:"solo",members:[m]});
    const publicWire=projectPublicComposition(p),decoded=readPublicComposition(JSON.parse(JSON.stringify(publicWire)));
    assert.deepEqual([hash(JSON.stringify(p)),hash(benchmarkParticipantKey(p)),hash(JSON.stringify(publicWire))],[source,recipe,wire]);
    const view=participantSettingView(m,"推理档位"),match=effort==="persistent"?"运行模式 persistent":"档位 max";
    assert.equal(view.fieldTitle,effort==="persistent"?"运行模式":"推理档位");assert.equal(view.notice,"");
    assert.ok(participantCaption({name:p.displayName,participant:p})!.endsWith(match));assert.ok(publicCompositionCaption(decoded,p.displayName).endsWith(match));
    assert.equal(m.version,null);assert.equal(m.endpoint,null);assert.equal(publicWire.members[0].effort,effort);
  }
});
test("an author can change the run setting without changing the source card or borrowing the source card's score",()=>{
  const fromMax=member("max"),changed={...fromMax,effort:"persistent",endpoint:"PRIVATE-ONLY",configuration:"PRIVATE-ONLY"};
  const p=readBenchmarkParticipant({schema:1,id:"independent",displayName:"我登记的组合",mode:"solo",members:[changed]});
  const board=appendRankingParticipant({...astraComparison,models:[]},{rowId:"new-row",participant:p,score:0,enrolled:[]});
  const cold=readDataset(JSON.stringify(board)),row=cold.models[0],view=participantSettingView(changed,"推理档位");
  assert.equal(view.fieldTitle,"本次作者登记的运行模式");assert.ok(view.notice.includes("所选卡名称标记为 max"));
  assert.equal(row.participant!.members[0].catalogId,fromMax.catalogId);assert.equal(row.participant!.members[0].name,fromMax.name);
  assert.deepEqual([row.participant!.members[0].effort,row.score,row.cost,row.originalMeasurement!.sourceUrl],["persistent",0,null,"#"]);
  const published=projectCombinationRanking(JSON.parse(JSON.stringify({dataset:cold})),true);
  const shown=publicCompositionCaption(published.rows[0].composition!,row.name);
  assert.equal(published.rows[0].value,0);assert.equal(published.citations.length,0);
  assert.ok(shown.includes("作者登记运行模式 persistent") && shown.includes("名称标记 max"));assert.doesNotMatch(JSON.stringify(published),/PRIVATE-ONLY|aa-20261216-/);
  assert.equal(participantSettingView({...fromMax,effort:null},"档位").caption,"本次运行设置未披露（名称标记 max）");
  for(const name of ["GPT-6.2 Sol (max)","GPT-6.3 Astra Fast (max)","Astra Max","My Model"]){
    assert.deepEqual(participantSettingView({...changed,name},"档位"),{fieldTitle:"档位",caption:"档位 persistent",notice:""});
  }
  assert.equal(participantSettingView({...changed,kind:"harness"},"推理档位").fieldTitle,"推理档位");
  assert.equal(participantSettingView({...changed,catalogId:"custom:my-card"},"档位").fieldTitle,"档位");
  assert.equal(participantSettingView({...changed,provider:"其他机构"},"档位").fieldTitle,"档位");
});

test("short plot labels separate the selected standard Astra card from the author's setting without repeating the tier",()=>{
  const actual=member("persistent"),max=member("max"),override={...max,effort:"persistent"};
  const row=(id:string,m:typeof actual,withPeer=false)=>({name:"同名组合",rowId:id,
    participant:readBenchmarkParticipant({schema:1,id,displayName:"同名组合",mode:withPeer?"sequence":"solo",
      members:withPeer?[{...max,kind:"harness",name:"合成的较长框架名",catalogId:"synthetic-harness",role:"运行",effort:null},m]:[m]})});
  const [same,change]=[row("a",actual),row("b",override)];
  assert.equal(participantBrief(same),actual.name);
  assert.equal(participantBrief(row("c",max)),max.name);
  assert.match(participantBrief(change),/\(max\).*作者登记：persistent/);
  assert.match(participantBrief(row("d",{...max,effort:null})),/\(max\).*作者登记：未填/);
  assert.match(participantCompact(same),/模式persistent/);
  assert.match(participantCompact(change),/卡max→设persistent/);
  assert.match(participantCompact(row("g",override,true)),/2:卡max→设persistent/);
  const twin=row("c",{...override,endpoint:"PRIVATE-ENDPOINT",configuration:"PRIVATE-CONFIG"});
  const scoped=participantLabelScope([change,twin]);
  const short=scoped.map(participantCompact);
  assert.notEqual(short[0],short[1]);
  assert.equal(participantCompact(scoped.slice(1)[0]),short[1]);
  assert.ok([...short,participantCompact(same),participantCompact(change)].every(s=>Array.from(s).length<=31&&!s.includes("PRIVATE")));
  for(const m of [{...override,catalogId:"my-independent-card"},{...override,provider:"另一机构"},
      {...override,name:"GPT-6.3 Astra Fast (max)"},{...override,kind:"harness" as const}]){
    assert.equal(participantBrief(row("independent",m)),m.name+" (persistent)");
  }
  assert.equal(override.name,max.name);assert.equal(override.catalogId,max.catalogId);
});
