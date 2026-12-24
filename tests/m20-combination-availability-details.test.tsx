import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { MODEL_CATEGORIES, RECORD_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { ModelLibraryDetails } from "../src/app/builder/_catalog/model-library-details";
import type { CatalogEditGuard } from "../src/app/builder/_catalog/catalog-edit-guard";
import type { ModelPreset } from "../src/shared/catalog/model-preset-entries";
import { combinationObservationsForCard } from "../src/shared/catalog/public-combination-observations";

function locate(id:string){
  for(const section of MODEL_CATEGORIES)for(const model of section.models){
    if(model.id===id)return {model,category:section.id,variantId:""};
    if(model.family?.variants.some(v=>v.id===id))return {model,category:section.id,variantId:id};
  }
  throw Error("Missing catalog card "+id);
}
const noWrite=()=>{throw Error("read-only catalog detail cannot write or select a participant")};
function view({model,category,variantId}:{model:ModelPreset;category:string;variantId:string},picker:boolean,removed=false){
  return renderToStaticMarkup(<ModelLibraryDetails card={{model,category,categoryLabel:category}} settings={{colors:{},descriptions:{},error:""}}
    guard={{leave:noWrite,confirmation:null} as unknown as CatalogEditGuard} removed={removed} variantId={variantId}
    onVariant={noWrite} onEdit={noWrite} onBack={noWrite} onSelect={picker?noWrite:null} participantOnly={picker} />);
}
const panel=(html:string)=>html.match(/<section[^>]*aria-label="关联公开组合参考"[^>]*>([\s\S]*?)<\/section>/)?.[1]??"";

test("ordinary details and participant picker explicitly report unavailable related references for the selected verified object or effort",()=>{
  for(const picker of [false,true]){
    for(const id of ["Google:Gemini Helium","Mistral:Mistral 5 Flash","Anthropic:Claude Opus 5.6","Anthropic:Claude Opus 5.6 (low)",
      "Google:Gemini 4 Neon (high)","OpenAI:GPT-6 Luna (max)","aa-20261216-gpt-6-3-astra-persistent","aa-20261216-gpt-6-3-astra-low"]){
      const selected=locate(id),html=panel(view(selected,picker));
      assert.match(html,/关联公开组合参考 · 暂无/);assert.match(html,/暂无与所选卡明确关联的公开组合参考/);
      assert.match(html,/实际组合测次、运行构建及端点未核.*不表示该配置从未参与组合/);
      assert.doesNotMatch(html,/查看组合评测原页/);
    }
    for(const [id,n] of [["Anthropic:Claude Opus 5.6 (max)",1],["Google:Gemini 4 Neon (xhigh)",1],
        ["aa-20261216-gpt-6-3-astra-max",1],["Anthropic:Claude Code",2],["OpenAI:Codex",1]] as const){
      const selected=locate(id),html=panel(view(selected,picker));
      assert.ok(html.includes("关联公开组合参考 · "+n));assert.match(html,/公开组合聚合或动态路由参考，非已绑定的单次实测/);
      const refs=combinationObservationsForCard({id});assert.equal(refs.length,n);
      assert.equal((html.match(/查看组合评测原页/g)??[]).length,n);
      for(const ref of refs)assert.ok(html.includes(ref.sourceUrl));
      assert.doesNotMatch(html,/当前目录暂无/);
    }
  }
});

test("unselected configuration families, authored namesakes, historical records and removed cards receive no invented availability statement",()=>{
  const generic=locate("effort-family:openai/gpt 6.3 astra");
  const history=RECORD_CATEGORIES.find(c=>c.id==="historical")!.models[0];
  const independent={id:"custom:independent",name:"Gemini Helium",provider:"Google",details:{
    sourceKind:"first-party" as const,sourceUrl:"https://example.invalid/author"}};
  for(const picker of [false,true]){
    assert.equal(panel(view(generic,picker)),"");
    assert.equal(panel(view({model:history,category:"historical",variantId:""},picker)),"");
    assert.equal(panel(view({model:independent,category:"custom",variantId:""},picker)),"");
    assert.equal(panel(view(locate("Google:Gemini Helium"),picker,true)),"");
  }
});
