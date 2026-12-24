import test from "node:test";
import assert from "node:assert/strict";
import { MODEL_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { catalogSearchIndex, searchCatalog } from "../src/shared/catalog/model-library-filter";
import { astraConfigurationGroups, formatModelLabel, isAstra63Family, modelReasoningOptions, splitModelLabel,
  standardAstraGeneration } from "../src/shared/catalog/model-label";
import { historicalExample, currentExample, astraComparison } from "../src/shared/catalog/ranking-snapshot-data";
import { builtinSnapshot } from "../src/app/builder/_leaderboards/ranking-snapshot";
import { readDataset } from "../src/shared/ranking";

const fixed=["low","medium","high","xhigh","max"];
test("explicit official and AA spellings identify the two standard families, without implying a new version or service",()=>{
  for(const gen of ["6.2","6.3"]){
    const aliases=[`GPT-${gen} Astra`,`GPT ${gen} Astra`,`gpt-${gen}-astra`,`gpt-${gen.replace(".","-")}-astra`,`Astra ${gen}`];
    for(const name of aliases){
      assert.equal(standardAstraGeneration(name),gen);
      assert.equal(isAstra63Family(name),gen==="6.3");
      const groups=astraConfigurationGroups(name)!;
      assert.deepEqual(groups[0],{title:"推理档位",choices:fixed});
      assert.deepEqual(groups.slice(1),gen==="6.3"?[{title:"运行模式",choices:["persistent"]}]:[]);
      assert.deepEqual(modelReasoningOptions(name),gen==="6.3"?[...fixed,"persistent"]:fixed);
      for(const effort of modelReasoningOptions(name)){
        for(const original of [name+" ("+effort+")",name+" · 档位："+effort]){
          const parts=splitModelLabel(original);
          assert.deepEqual(parts,{name,effort});assert.equal(formatModelLabel(parts.name,parts.effort,original),original);
        }
      }
      if(gen==="6.2")assert.deepEqual(splitModelLabel(name+" (persistent)"),{name:name+" (persistent)",effort:""});
    }
  }
  for(const name of ["GPT-6.3 Astra Fast","GPT-6.3 Astra Ultrafast","gpt-6.2-astra-pro","gpt-6.30-astra","Astra","custom/gpt-6.3-astra","GPT-6.2 Sol"]) {
    assert.equal(standardAstraGeneration(name),undefined);assert.equal(astraConfigurationGroups(name),undefined);
    assert.deepEqual(modelReasoningOptions(name),["minimal",...fixed]);assert.equal(splitModelLabel(name+" (persistent)").effort,"");
  }
});
test("source IDs and variant spellings stay distinct; searching official/AA aliases can find the real standard cards",()=>{
  const language=MODEL_CATEGORIES.find(s=>s.id==="language")!;
  const cards=language.models.filter(c=>c.provider==="OpenAI" && !!c.family && standardAstraGeneration(c.name)!==undefined);
  assert.equal(cards.length,2);
  const sections=[{...language,models:cards}],idx=catalogSearchIndex(sections,{},{}),ids=cards.map(c=>c.id);
  const old=JSON.stringify(cards.map(c=>[c.id,c.family!.variants.map(v=>[v.id,v.name])]));
  for(const c of cards){
    const gen=standardAstraGeneration(c.name)!;
    assert.deepEqual(c.family!.variants.map(v=>splitModelLabel(v.name).effort.toLowerCase()),gen==="6.3"?[...fixed,"persistent"]:fixed);
    for(const name of [`gpt-${gen}-astra`,`gpt-${gen.replace(".","-")}-astra`]){
      const hits=searchCatalog(sections,"all",idx,[name]).flatMap(x=>x.models);
      assert.deepEqual(hits.map(x=>x.id),[c.id]);assert.strictEqual(hits[0],c);
    }
  }
  assert.deepEqual(cards.map(c=>c.id),ids);assert.equal(JSON.stringify(cards.map(c=>[c.id,c.family!.variants.map(v=>[v.id,v.name])])),old);
});
test("looking up aliases does not rewrite the archived boards, author names, edits, original observations or row IDs",()=>{
  assert.deepEqual(builtinSnapshot("default"),historicalExample);
  const before=[historicalExample,currentExample,astraComparison].map(d=>JSON.stringify(d));
  const draft=readDataset(JSON.stringify({...astraComparison,models:astraComparison.models.map((r,i)=>i===0?
    {...r,name:"gpt-6.3-astra · 档位：max",score:0,cost:null}:r)}));
  const row=draft.models[0],snap=JSON.stringify(draft),orig=splitModelLabel(row.name);
  assert.equal(isAstra63Family(orig.name),true);assert.equal(formatModelLabel(orig.name,orig.effort,row.name),row.name);
  assert.equal(row.score,0);assert.equal(row.cost,null);assert.equal(row.rowId,astraComparison.models[0].rowId);
  assert.deepEqual(row.originalMeasurement,astraComparison.models[0].originalMeasurement);
  assert.equal(JSON.stringify(draft),snap);
  assert.deepEqual([historicalExample,currentExample,astraComparison].map(d=>JSON.stringify(d)),before);
});

test("only an exact standard-family query removes mistaken built-in siblings; partial searches and independent aliases survive",()=>{
  const language=MODEL_CATEGORIES.find(s=>s.id==="language")!;
  const real=language.models.filter(m=>m.provider==="OpenAI" &&
    (standardAstraGeneration(m.name)!==undefined || m.id==="api-model:openai/gpt-6.2-astra-pro"));
  const near={id:"synthetic-other-model",provider:"合成机构",name:"独立模型",keywords:"gpt-6.2-astra Astra 6.3"};
  const own={id:"custom:separate",provider:"OpenAI",name:"私有别名",keywords:"gpt-6.2-astra Astra 6.3"};
  const sections=[{...language,models:[...real,near]},{id:"custom",label:"自建",models:[own]}];
  const ix=catalogSearchIndex(sections,{},{});
  const find=(q:string)=>searchCatalog(sections,"all",ix,q.toLowerCase().split(/\s+/)).flatMap(s=>s.models.map(m=>m.id));
  const std=(g:string)=>real.find(m=>standardAstraGeneration(m.name)===g)!.id;
  assert.deepEqual(new Set(find("Astra 6.3")),new Set([std("6.3"),near.id,own.id]));
  assert.deepEqual(new Set(find("gpt-6.2-astra")),new Set([std("6.2"),near.id,own.id]));
  assert.deepEqual(find("gpt-6-3-astra"),[std("6.3")]);
  const pro="api-model:openai/gpt-6.2-astra-pro";
  assert.ok(find("astra").includes(pro));assert.ok(find("gpt-6.2-astra pro").includes(pro));
  assert.ok(find("astra").includes(std("6.2")) && find("astra").includes(std("6.3")));
});

test("all ten exact family spellings isolate one real card in the full directory; authored aliases remain independent",()=>{
  const ix=catalogSearchIndex(MODEL_CATEGORIES,{},{}),full=(q:string)=>searchCatalog(MODEL_CATEGORIES,"all",ix,q.toLowerCase().split(/\s+/)).flatMap(s=>s.models.map(m=>m.id));
  for(const gen of ["6.2","6.3"]){
    const id=gen==="6.2"?"OpenAI:gpt-6.2-astra":"effort-family:openai/gpt 6.3 astra";
    for(const q of [`GPT-${gen} Astra`,`GPT ${gen} Astra`,`gpt-${gen}-astra`,`gpt-${gen.replace(".","-")}-astra`,`Astra ${gen}`])assert.deepEqual(full(q),[id],q);
  }
  assert.ok(full("sol").includes("OpenAI:gpt-6.2-sol"));
  const language=MODEL_CATEGORIES.find(s=>s.id==="language")!;
  const saved={id:"custom:other",name:"作者保留本名",provider:"私设机构"};
  const sections=[language,{id:"custom",label:"自建",models:[saved]}];
  const authored=catalogSearchIndex(sections,{},{"私设机构":{alias:"Astra 6.2"}});
  const hits=searchCatalog(sections,"all",authored,["astra","6.2"]).flatMap(s=>s.models);
  assert.deepEqual(hits.map(m=>m.id),["OpenAI:gpt-6.2-astra","custom:other"]);assert.strictEqual(hits[1],saved);
});
