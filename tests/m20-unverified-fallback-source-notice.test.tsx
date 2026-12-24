import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { MODEL_CATEGORIES, RECORD_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { currentExample, CURRENT_EXAMPLE_SNAPSHOT } from "../src/shared/catalog/ranking-snapshot-data";
import { LEADERBOARD_PRESETS } from "../src/shared/catalog/leaderboard-presets";
import { archivedFallbackQueryNotice, archivedFallbackRecordNotice, catalogSearchIndex, searchCatalog, participantCatalogKind } from "../src/shared/catalog/model-library-filter";
import { ModelLibraryDetails } from "../src/app/builder/_catalog/model-library-details";
import type { CatalogEditGuard } from "../src/app/builder/_catalog/catalog-edit-guard";
import type { ModelPreset } from "../src/shared/catalog/model-preset-entries";

const bases=["Claude Fable 5.2","Claude Opus 5.5","Claude Sonnet 5.5"];
const terms=(x:string)=>x.toLowerCase().split(/\s+/);
const noWrite=()=>{throw Error("catalog reading is not a write or selection")};
function detail(model:ModelPreset,category:string){
  return renderToStaticMarkup(<ModelLibraryDetails card={{model,category,categoryLabel:category}} settings={{colors:{},descriptions:{},error:""}}
    variantId="" onVariant={noWrite} guard={{leave:noWrite,confirmation:null} as unknown as CatalogEditGuard}
    removed={false} onBack={noWrite} onEdit={noWrite} onSelect={null}/>);
}

test("three complete historically unresolved fallback query labels remain in the dated source, not invented participant cards",()=>{
  const archive=JSON.stringify(currentExample),preset=LEADERBOARD_PRESETS.find(p=>p.id===CURRENT_EXAMPLE_SNAPSHOT)!;
  const objectIndex=catalogSearchIndex(MODEL_CATEGORIES,{},{}),participatable=MODEL_CATEGORIES.filter(c=>participantCatalogKind(c.id));
  const evaluationSections=RECORD_CATEGORIES.filter(c=>!["openrouter","release-history"].includes(c.id));
  const evaluationIndex=catalogSearchIndex(evaluationSections,{},{});
  for(const base of bases){
    const label=base+" (max, Default Fallback)",old=currentExample.models.find(r=>r.name===label)!;
    assert.ok(old.rowId);assert.deepEqual(preset.dataset.models.find(r=>r.rowId===old.rowId),old);
    const t=terms(label),note=archivedFallbackQueryNotice(t);
    assert.match(note,/智能指数精选 · 2026-12-16/);assert.match(note,/未核实完整实际回退配置/);assert.match(note,/不是原历史配置的替代/);
    assert.equal(archivedFallbackQueryNotice(terms(base)),"");
    assert.deepEqual(searchCatalog(MODEL_CATEGORIES,"all",objectIndex,t),[]);
    assert.deepEqual(searchCatalog(participatable,"all",objectIndex,t),[]);
    const hit=searchCatalog(evaluationSections,"all",evaluationIndex,t);
    assert.deepEqual(hit.flatMap(c=>c.models.map(m=>m.id)),["Anthropic:Claude Code - "+base+" (Max, Default Fallback)"]);
  }
  for(const query of ["Claude Fable 5.2 (high, Default Fallback)","Claude Opus 5.6 (max, Default Fallback)","Default Fallback","Claude Opus 5.5 max","作者模型"]){
    assert.equal(archivedFallbackQueryNotice(terms(query)),"");
  }
  assert.equal(JSON.stringify(currentExample),archive);
});

test("three distinct actual evaluation records have a read-only caveat, not a reassignment of their original data",()=>{
  const group=RECORD_CATEGORIES.find(c=>c.id==="agent-config")!,original=JSON.stringify(group);
  for(const base of bases){
    const id="Anthropic:Claude Code - "+base+" (Max, Default Fallback)",record=group.models.find(c=>c.id===id)!;
    assert.ok(record);assert.match(archivedFallbackRecordNotice(group.id,record),/独立的 Claude Code 名义评测运行记录.*不是.*模型历史行/);
    const html=detail(record,group.id);
    assert.match(html,/id="studio-model-library-fallback-context"/);
    assert.match(html,/完整实际回退配置未核实/);
    assert.match(html,/评测记录 ·/); // retain the existing record's own evidence surface
    assert.equal(archivedFallbackRecordNotice("language",record),"");
    assert.equal(archivedFallbackRecordNotice("custom",{...record,id:"custom:author"}),"");
  }
  const other=group.models.find(c=>c.id==="Anthropic:Claude Code - Claude Fable 5.2 (High, Default Fallback)")!;
  assert.ok(other);assert.equal(archivedFallbackRecordNotice(group.id,other),"");
  assert.doesNotMatch(detail(other,group.id),/id="studio-model-library-fallback-context"/);
  assert.equal(JSON.stringify(group),original);
});
