import {test} from "node:test";
import assert from "node:assert/strict";
import {renderToStaticMarkup} from "react-dom/server";
import {MODEL_CATEGORIES} from "../src/shared/catalog/model-preset-catalog";
import {customModel,parseCustomData} from "../src/shared/model-card-records";
import {benchmarksForModel} from "../src/shared/catalog/model-benchmark-library";
import {ModelBenchmarkPanel} from "../src/app/builder/model-benchmark-panel";
import {filterCatalog,isFirstParty,type CatalogFilters} from "../src/shared/catalog/model-library-filter";

test("independently authored exact namesake cannot inherit known public results merely from name/provider",()=>{
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!;
  const original=language.models.find(c=>c.id==="Kimi:Kimi K3.1 Pro")!;
  const history=benchmarksForModel(original);
  assert.ok(history.length>0);
  const author=customModel({name:original.name,provider:original.provider,details:{
    version:"synthetic-independent-local-v9",sourceUrl:"https://example.invalid/independent"
  }});
  const {models:[cold]}=parseCustomData(JSON.stringify({models:[author],colors:{},descriptions:{}}));
  assert.notEqual(cold.id,original.id);
  assert.equal(cold.details?.version,"synthetic-independent-local-v9");
  assert.equal(cold.details?.sourceUrl,"https://example.invalid/independent");
  assert.deepEqual(benchmarksForModel(cold),[]);
  const exactSource=customModel({name:original.name,provider:original.provider,details:{sourceUrl:original.details?.sourceUrl,sourceKind:"first-party"}});
  assert.deepEqual(benchmarksForModel(exactSource),[]);
  const generic:CatalogFilters={category:"all",membership:"all",modelScope:"all",browseMode:"category",publisher:"",dateKind:"all",sourceScope:"measured",view:"objects"};
  const hits=filterCatalog([{...language,models:[original]},{id:"custom",label:"自建",models:[cold]}],generic).flatMap(s=>s.models);
  assert.deepEqual(hits.map(m=>m.id),[original.id]);
  const declared=parseCustomData(JSON.stringify({models:[exactSource],colors:{},descriptions:{}})).models[0];
  assert.equal(declared.details?.sourceKind,"first-party"); // keep the author's exact declaration
  assert.equal(isFirstParty(declared),false);
  assert.equal(isFirstParty(original),true);
  const official=filterCatalog([{...language,models:[original]},{id:"custom",label:"自建",models:[declared]}],{...generic,sourceScope:"first-party"}).flatMap(s=>s.models);
  assert.deepEqual(official.map(m=>m.id),[original.id]);
  assert.deepEqual(benchmarksForModel(original),history);
  const html=renderToStaticMarkup(<ModelBenchmarkPanel records={benchmarksForModel(cold)} independentCard/>);
  assert.match(html,/自建卡不会因同名自动继承公开评测/);
  assert.doesNotMatch(html,/3\.68|33\.4|47 分|example\.invalid/);
});
