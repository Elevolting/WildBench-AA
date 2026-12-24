import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MODEL_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { PUBLIC_COMBINATION_CARDS } from "../src/shared/catalog/public-combination-observations";
import { combinationEvidenceLinks } from "../src/app/builder/_catalog/combination-evidence-links";
import { ModelLibraryDetails } from "../src/app/builder/_catalog/model-library-details";
import { initialCatalogSearch,useCatalogHistory } from "../src/app/builder/_catalog/use-catalog-history";
import type { CatalogEditGuard } from "../src/app/builder/_catalog/catalog-edit-guard";

const [codex,opus,devin,google,sonnet,dynamic,muse,vibe]=PUBLIC_COMBINATION_CARDS;
const get=(id:string,section="public-combination")=>combinationEvidenceLinks(section,id,MODEL_CATEGORIES);
test("seven fixed public references navigate only via thirteen disclosed or vendor-confirmed nominal IDs, never a dynamic or unverified fallback",()=>{
  assert.deepEqual([codex,opus,devin,google,sonnet,dynamic,muse,vibe].map(c=>get(c.id).map(t=>t.variantId||t.parent.id)),[
    ["OpenAI:Codex","aa-20261216-gpt-6-3-astra-max"],["Anthropic:Claude Code","Anthropic:Claude Opus 5.6 (max)"],
    ["Cognition:Devin Fusion CLI","Anthropic:Claude Opus 5.5 (max)"],["Google:Antigravity CLI","Google:Gemini 4 Neon (xhigh)"],
    ["Anthropic:Claude Code","Anthropic:Claude Sonnet 5.6 (low)"],[],["Meta:Muse Code","Meta:Muse Wonder Full (max)"],["Mistral Vibe:Mistral Vibe"]]);
  const link=get(codex.id)[1];assert.equal(link.parent.id,"effort-family:openai/gpt 6.3 astra");assert.equal(link.section,"language");
  assert.deepEqual(get(link.variantId,"language").map(l=>l.parent.id),[codex.id]);
  assert.deepEqual(get("Anthropic:Claude Code","harness").map(l=>l.parent.id),[opus.id,sonnet.id]);
  assert.equal(get(opus.id)[1].variantId,"Anthropic:Claude Opus 5.6 (max)");
  assert.equal(get(sonnet.id)[1].variantId,"Anthropic:Claude Sonnet 5.6 (low)");
  assert.deepEqual(get("Anthropic:Claude Opus 5.6 (low)","language"),[]);
  assert.deepEqual(get("Anthropic:Claude Sonnet 5.6 (max)","language"),[]);
  for(const [id,section] of [[link.variantId,"custom"],[link.variantId,"harness"],["aa-20261216-gpt-6-3-astra-low","language"],["GitHub Copilot CLI:GitHub Copilot CLI","harness"]])assert.deepEqual(get(id,section),[]);
  // Future ambiguity must not silently open the other card. Matching by display text is never a fallback.
  const ambiguous=[...MODEL_CATEGORIES,{id:"language",label:"合成",models:[{id:link.variantId,name:"同名档",provider:"测试"}]}];
  assert.deepEqual(combinationEvidenceLinks("public-combination",codex.id,ambiguous).map(l=>l.parent.id),["OpenAI:Codex"]);
});

test("ordinary record details expose only deliberate navigation; a picker/removed card cannot turn that into a selection",()=>{
  const guard={leave(){throw Error("a render must not navigate or write")},confirmation:null} as unknown as CatalogEditGuard;
  const base={card:{model:codex,category:"public-combination",categoryLabel:"公开组合"},guard,
    settings:{colors:{},descriptions:{},error:""},removed:false,variantId:"",onVariant(){},onEdit(){},
    onBack(){},onSelect:null,onEvidence(){throw Error("a render must not follow a link")},evidenceLinks:get(codex.id)};
  const draw=(options:Partial<Parameters<typeof ModelLibraryDetails>[0]>={})=>renderToStaticMarkup(createElement(ModelLibraryDetails,{...base,...options}));
  const html=draw();assert.equal((html.match(/data-catalog-evidence-target=/g)||[]).length,2);
  assert.match(html,/查看成员资料：GPT-6\.3 Astra \(max\)/);assert.match(html,/查看成员资料：Codex/);
  for(const disabled of [{participantOnly:true},{removed:true},{onSelect:()=>{throw Error("never auto-select")}}]){
    assert.doesNotMatch(draw(disabled),/data-catalog-evidence-target/);
  }
});

test("old evidence intent cannot revive after opening the same exact card a second time",t=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,"window");
  const stack:unknown[]=[{}];let at=0;
  const history={get state(){return stack[at]},replaceState(value:unknown){stack[at]=structuredClone(value)},
    pushState(value:unknown){stack.splice(++at);stack[at]=structuredClone(value)},back(){at--}};
  Object.defineProperty(globalThis,"window",{configurable:true,value:{history}});
  t.after(()=>{if(saved)Object.defineProperty(globalThis,"window",saved);else Reflect.deleteProperty(globalThis,"window")});
  const search={...initialCatalogSearch,view:"evaluations" as const,category:"public-combination",query:"codex"},
    source={section:search.category,modelId:codex.id,variant:""},position={modelId:codex.id,trigger:"first",offset:42},
    target={modelId:"OpenAI:Codex",trigger:"target",offset:0};
  let step=0,old:()=>boolean=()=>{throw Error("missing earlier visit")},oldOnList:boolean|undefined,oldAtNewOpen:boolean|undefined,fresh:boolean|undefined;
  function Probe(){
    const h=useCatalogHistory(true,()=>false,()=>{});
    const go=()=>h.followEvidence(source,{...initialCatalogSearch,category:"harness"},"harness",target,"");
    // React re-renders this same component on each state advance; the retained callback is not recreated.
    if(step===0){step++;h.open(search,source.section,position)}
    else if(step===1){step++;old=go;history.back();oldOnList=old();h.open(search,source.section,position);oldAtNewOpen=old()}
    else if(step===2){step++;fresh=go()}
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  assert.deepEqual([step,oldOnList,oldAtNewOpen,fresh],[3,false,false,true]);
  assert.equal(stack.length,2);assert.deepEqual((stack[0] as {wildbenchCatalog:{search:unknown}}).wildbenchCatalog.search,search);
});
