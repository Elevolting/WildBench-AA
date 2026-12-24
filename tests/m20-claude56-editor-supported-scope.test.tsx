import {test} from "node:test";
import assert from "node:assert/strict";
import {renderToStaticMarkup} from "react-dom/server";
import {documentedConfigurationGroups,modelReasoningOptions,splitModelLabel,formatModelLabel} from "../src/shared/catalog/model-label";
import {ModelLabelEditor} from "../src/app/builder/model-label-editor";
import {useModelLabelDrafts} from "../src/app/builder/_leaderboards/model-label-drafts";
import {MODEL_CATEGORIES} from "../src/shared/catalog/model-preset-catalog";

function Form({name}:{name:string}){
  const drafts=useModelLabelDrafts("synthetic-cl56");
  return <ModelLabelEditor field={drafts.field("stable",name)} rowNumber={1}
    nameTestId="editor-name" effortTestId="editor-settings" onCommit={()=>{throw Error("render cannot commit")}}/>;
}
test("exact official Claude 5.6 choices have five declared efforts but legacy author labels roundtrip",()=>{
  const allowed=["low","medium","high","xhigh","max"];
  const family=MODEL_CATEGORIES.find(x=>x.id==="language")!;
  for(const name of ["Claude Opus 5.6","Claude Sonnet 5.6","claude-opus-5-6","claude-sonnet-5-6"]){
    assert.deepEqual(modelReasoningOptions(name),allowed);
    assert.deepEqual(documentedConfigurationGroups(name),[{title:"厂商支持推理档位",choices:allowed}]);
    for(const legacy of ["minimal","non-thinking"]){
      const original=name+" ("+legacy+")",parsed=splitModelLabel(original);
      assert.equal(parsed.effort,legacy);assert.equal(formatModelLabel(parsed.name,parsed.effort,original),original);
      const html=renderToStaticMarkup(<Form name={original}/>);
      assert.match(html,/role="dialog" aria-label="第 1 行推理档位"/);
      assert.ok(html.includes(legacy));assert.match(html,/data-testid="editor-settings"/);
    }
  }
  for(const name of ["Claude Opus 5.6 Fast","Claude Sonnet 5.5","其他模型"]){
    assert.equal(documentedConfigurationGroups(name),undefined);
    assert.ok(modelReasoningOptions(name).includes("minimal"));
    assert.match(renderToStaticMarkup(<Form name={name+" (minimal)"}/>),/role="dialog" aria-label="第 1 行思考档位"/);
  }
  for(const name of ["Claude Opus 5.6","Claude Sonnet 5.6"]){
    const card=family.models.find(m=>m.id==="Anthropic:"+name)!;
    assert.deepEqual(card.family?.variants.map(v=>splitModelLabel(v.name).effort),allowed);
  }
});
