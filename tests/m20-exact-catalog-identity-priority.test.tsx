import { test } from "node:test";
import assert from "node:assert/strict";
import { MODEL_CATEGORIES } from "../src/app/builder/model-preset-catalog";
import { catalogIdentityNotice, catalogSearchIndex, filterCatalog, participantCatalogKind, searchCatalog, type CatalogFilters } from "../src/app/builder/_catalog/model-library-filter";
import { selectedParticipantMember } from "../src/app/builder/_catalog/participant-member";

const filters:CatalogFilters={category:"all",membership:"all",modelScope:"all",browseMode:"category",publisher:"",dateKind:"all",sourceScope:"all",view:"objects"};
const objects=MODEL_CATEGORIES.filter(c=>participantCatalogKind(c.id));
const custom={id:"custom",label:"自建",models:[{id:"custom:synthetic-helium",name:"Gemini Helium",provider:"合成作者"}]};
const providers={Google:{alias:"作者谷歌别名"},DeepSeek:{alias:"作者深度求索"}};
const terms=(q:string)=>q.trim().toLowerCase().split(/\s+/);
test("exact vendor-card identity is prioritized but independent matches are retained with their existing identity",()=>{
  const source=filterCatalog([...objects,custom],filters),ix=catalogSearchIndex(source,{},providers);
  const rows=[
    ["Gemini 4 Hydrogen","Google:gemini-4-hydrogen"],["gemini-4-hydrogen","Google:gemini-4-hydrogen"],
    ["Gemini 4 Hydrogen xhigh","Google:gemini-4-hydrogen"],["Gemini Helium","Google:Gemini Helium"],["gemini-helium","Google:Gemini Helium"],
    ["Step 5","StepFun:Step 5"],["step-5","StepFun:Step 5"],["Step 5 Preview","StepFun:Step 5 Preview"],["step-5-preview","StepFun:Step 5 Preview"],
    ["DeepSeek V4.1 Flash 1017","DeepSeek:DeepSeek V4.1 Flash 1017"],["DeepSeek-V4.1-Flash-1017","DeepSeek:DeepSeek V4.1 Flash 1017"],
    ["DeepSeek V4.1 Flash 1214","DeepSeek:DeepSeek V4.1 Flash 1214"],
  ] as const;
  for(const [query,id] of rows){
    const t=terms(query),matches=searchCatalog(source,"all",ix,t),language=matches.find(s=>s.id==="language")!;
    assert.equal(language.models[0].id,id,query);
    assert.strictEqual(language.models[0],source.find(s=>s.id==="language")!.models.find(m=>m.id===id));
    // No result hidden just because it cites another edition, has a preview name or is independently authored.
    assert.deepEqual(new Set(matches.flatMap(s=>s.models)),new Set(source.flatMap(s=>s.models.filter(m=>t.every(term=>ix.get(m)!.includes(term))))),query);
    assert.match(catalogIdentityNotice(t,matches),/精确目录入口.*其他匹配保留.*不会自动选用/);
  }
  const hits=searchCatalog(source,"all",ix,terms("Gemini Helium"));
  assert.equal(hits.find(s=>s.id==="custom")?.models[0].id,custom.models[0].id);
  assert.match(catalogIdentityNotice(terms("Gemini Helium"),hits.filter(s=>s.id==="custom")),/当前筛选未列出/);
});

test("rolling service references, fuzzy terms and author provider aliases stay ordinary independent matches",()=>{
  const source=filterCatalog(objects,filters),ix=catalogSearchIndex(source,{},providers);
  for(const q of ["deepseek-flash","DeepSeek V4.1 Flash","DeepSeek","Hydrogen","深度求索","通义千问","作者谷歌别名","作者深度求索"]){
    const t=terms(q),matches=searchCatalog(source,"all",ix,t);
    const expected=source.flatMap(s=>s.models.filter(m=>t.every(term=>ix.get(m)!.includes(term))));
    assert.deepEqual(matches.flatMap(s=>s.models),expected,q);
    if(q==="deepseek-flash"){
      assert.match(catalogIdentityNotice(t,matches),/可迁移.*不是某个历史版本的固定选择器/);
      const cards=matches.flatMap(s=>s.models);
      for(const id of ["DeepSeek:DeepSeek V4.1 Flash","DeepSeek:DeepSeek V4.1 Flash 1214"]){
        const card=cards.find(m=>m.id===id)!;
        const chosen=selectedParticipantMember(card.family?.base??card,{category:"language",effort:null});
        assert.equal(chosen.catalogId,id);assert.equal(chosen.endpoint,null);assert.equal(chosen.effort,null);
        if(id.endsWith("1214"))assert.equal(chosen.version,null);
      }
    }else assert.equal(catalogIdentityNotice(t,matches),"");
  }
});
