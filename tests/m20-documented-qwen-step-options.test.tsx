import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { documentedConfigurationGroups, modelReasoningOptions, splitModelLabel, formatModelLabel } from "../src/shared/catalog/model-label";
import { ModelLabelEditor } from "../src/app/builder/model-label-editor";
import { useModelLabelDrafts } from "../src/app/builder/_leaderboards/model-label-drafts";
import { MODEL_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { currentExample } from "../src/shared/catalog/ranking-snapshot-data";

function Form({ name }: { name: string }) {
  const drafts = useModelLabelDrafts("synthetic-m20-qwen-step");
  return <ModelLabelEditor field={drafts.field("stable",name)} rowNumber={1} nameTestId="editor-name" effortTestId="editor-settings"
    onCommit={()=>{throw Error("render cannot commit")}}/>;
}

test("exact Qwen4 Max and Step 5 author menus present the documented configuration choices without migration", () => {
  const native = ["low","high","xhigh"], step = ["low","medium","high","xhigh","max"];
  for (const name of ["Qwen4 Max","qwen4-max","Qwen4-Max"]) {
    assert.deepEqual(splitModelLabel(name),{name,effort:""});
    assert.deepEqual(modelReasoningOptions(name),native);
    assert.deepEqual(documentedConfigurationGroups(name),[{title:"厂商原生推理档位（接口别名不自动换算）",choices:native}]);
    for (const token of ["minimal","medium","max","high","xHigh"]) {
      const original=name+" ("+token+")", parsed=splitModelLabel(original);
      assert.equal(parsed.effort,token); assert.equal(formatModelLabel(parsed.name,parsed.effort,original),original);
      const html=renderToStaticMarkup(<Form name={original}/>);
      assert.match(html,/role="dialog" aria-label="第 1 行推理档位"/);
      if(["minimal","medium","max"].includes(token))assert.match(html,/当前作者登记原词/);
    }
  }
  for(const name of ["Step 5","step-5"]){
    assert.deepEqual(modelReasoningOptions(name),step);
    assert.deepEqual(documentedConfigurationGroups(name),[{title:"厂商支持推理档位",choices:step}]);
    for(const token of ["minimal","max","non-thinking"]){
      const original=name+" ("+token+")",parsed=splitModelLabel(original);
      assert.equal(formatModelLabel(parsed.name,parsed.effort,original),original);
      const html=renderToStaticMarkup(<Form name={original}/>);
      assert.match(html,/role="dialog" aria-label="第 1 行推理档位"/);
      assert.equal(html.includes("当前作者登记原词"),token!=="max");
    }
  }
  for(const name of ["Step 5 Preview","step-5-preview","Qwen4 Max Preview","Qwen3 Max","其他模型"]){
    assert.equal(documentedConfigurationGroups(name),undefined);
    assert.ok(modelReasoningOptions(name).includes("minimal"));
    assert.match(renderToStaticMarkup(<Form name={name+" (minimal)"}/>),/role="dialog" aria-label="第 1 行思考档位"/);
  }
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!;
  for(const id of ["Alibaba:Qwen4 Max","StepFun:Step 5","StepFun:Step 5 Preview"])assert.ok(language.models.some(m=>m.id===id));
  const dated=JSON.stringify(currentExample);
  for(const row of currentExample.models.filter(r=>["Qwen4 Max","Step 5"].includes(r.name))){
    const raw=row.name, parsed=splitModelLabel(raw);
    assert.equal(formatModelLabel(parsed.name,parsed.effort,raw),raw);
  }
  assert.equal(JSON.stringify(currentExample),dated);
});
