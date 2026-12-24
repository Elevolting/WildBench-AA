import {test} from "node:test";
import assert from "node:assert/strict";
import {MODEL_CATEGORIES} from "../src/shared/catalog/model-preset-catalog";
import {selectedParticipantMember} from "../src/app/builder/_catalog/participant-member";
import {benchmarksForModel} from "../src/shared/catalog/model-benchmark-library";
import {combinationObservationsForCard} from "../src/shared/catalog/public-combination-observations";

test("verified official API capability options keep the existing base identity and never inherit combined scores",()=>{
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!;
  for(const name of ["Claude Opus 5.6","Claude Sonnet 5.6"]){
    const family=language.models.find(m=>m.id==="Anthropic:"+name)!;
    assert.equal(family.family?.base?.id,family.id);
    assert.equal(family.family?.variants.length,5);
    assert.deepEqual(family.family?.variants.map(v=>v.name.split("(").at(-1)?.replace(")","")).sort(),["high","low","max","medium","xhigh"]);
    assert.match(family.details?.facts?.find(f=>f.label==="厂商固定模型 ID")?.value??"",/固定快照/);
    assert.throws(()=>selectedParticipantMember(family,{category:"language",effort:null}));
    assert.equal(selectedParticipantMember(family.family!.base!,{category:"language",effort:null}).version,null);
    for(const card of family.family!.variants){
      const effort=card.name.split("(").at(-1)!.replace(")","");
      const chosen=selectedParticipantMember(card,{category:"language",effort});
      assert.equal(chosen.version,null);assert.equal(chosen.endpoint,null);assert.equal(chosen.effort,effort);
      assert.equal(card.details?.sourceKind,"first-party");
      assert.equal(benchmarksForModel(card).length,0);
      const refs=combinationObservationsForCard(card);
      assert.equal(refs.length,(name.includes("Opus")&&effort==="max"||name.includes("Sonnet")&&effort==="low")?1:0);
      if(refs.length)assert.match(refs[0].caveat,/名义.*(回退|后备)/);
    }
  }
});
