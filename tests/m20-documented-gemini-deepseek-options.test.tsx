import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { documentedConfigurationGroups, modelReasoningOptions, splitModelLabel, formatModelLabel } from "../src/shared/catalog/model-label";
import { ModelLabelEditor } from "../src/app/builder/model-label-editor";
import { useModelLabelDrafts } from "../src/app/builder/_leaderboards/model-label-drafts";
import { MODEL_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { historicalExample, currentExample } from "../src/shared/catalog/ranking-snapshot-data";

function Form({ name }: { name:string }) {
  const drafts=useModelLabelDrafts("synthetic-m20-dated-vendors");
  return <ModelLabelEditor field={drafts.field("stable",name)} rowNumber={1} nameTestId="editor-name" effortTestId="editor-setting"
    onCommit={()=>{throw Error("menu presentation cannot update author's row")}} />;
}

test("exact documented Gemini and dated DeepSeek service choices keep original historical labels and model identities",()=>{
  const rows=[
    [["Gemini 4 Hydrogen","gemini-4-hydrogen"],["low","medium","high","xhigh"]],
    [["Gemini Helium","gemini-helium"],["minimal","low","medium","high","xhigh"]],
    [["DeepSeek V4.1 Flash 1214","DeepSeek-V4.1-Flash-1214","deepseek-flash"],["low","high","max"]],
  ] as const;
  for(const [names,allowed] of rows)for(const name of names){
    assert.deepEqual(modelReasoningOptions(name),allowed);
    const group=documentedConfigurationGroups(name)!;
    assert.equal(group.length,1);assert.deepEqual(group[0].choices,allowed);
    assert.match(group[0].title,/默认 high/);
    const blank=renderToStaticMarkup(<Form name={name}/>);
    assert.match(blank,/role="dialog" aria-label="第 1 行推理档位"/);assert.match(blank,/\+ 档位/);
    assert.doesNotMatch(blank,/当前 high/); // do not pre-fill the provider default
    for(const token of ["minimal","max","xhigh","non-thinking"]){
      const original=name+" ("+token+")", parsed=splitModelLabel(original);
      assert.equal(parsed.name,name);assert.equal(parsed.effort,token);
      assert.equal(formatModelLabel(parsed.name,parsed.effort,original),original);
      const html=renderToStaticMarkup(<Form name={original}/>);
      assert.equal(html.includes("当前作者登记原词"),!(allowed as readonly string[]).includes(token));
    }
  }
  for(const name of ["DeepSeek V4.1 Flash 1214","DeepSeek-V4.1-Flash-1214"]){
    assert.match(documentedConfigurationGroups(name)![0].title,/2026-12-23.+非固定1214路由/);
  }
  const rolling=documentedConfigurationGroups("deepseek-flash")![0].title;
  assert.match(rolling,/滚动服务档.+非固定版本/);assert.doesNotMatch(rolling,/1214/);
  for(const name of ["DeepSeek V4.1 Flash","DeepSeek V4.1 Flash 1017","DeepSeek-V4.1-Flash-1214-preview","Gemini 4 Hydrogen Preview","Gemini Helium Preview","Gemini 4 Pro"]){
    assert.equal(documentedConfigurationGroups(name),undefined);
    assert.ok(modelReasoningOptions(name).includes("minimal"));
    assert.match(renderToStaticMarkup(<Form name={name+" (minimal)"}/>),/role="dialog" aria-label="第 1 行思考档位"/);
  }
  const cards=MODEL_CATEGORIES.find(c=>c.id==="language")!.models;
  const h=cards.find(c=>c.id==="Google:gemini-4-hydrogen")!,he=cards.find(c=>c.id==="Google:Gemini Helium")!;
  const old=cards.find(c=>c.id==="DeepSeek:DeepSeek V4.1 Flash 1017")!,d=cards.find(c=>c.id==="DeepSeek:DeepSeek V4.1 Flash 1214")!;
  assert.notEqual(h.id,he.id);assert.ok(h.family?.variants.some(v=>v.id==="Google:Gemini 4 Hydrogen (xhigh)"));
  assert.notEqual(d.id,old.id);assert.ok(d.family?.variants.some(v=>v.id==="DeepSeek:DeepSeek V4.1 Flash 1214 (max)"));
  assert.ok(old.family?.variants.some(v=>v.id==="DeepSeek:DeepSeek V4.1 Flash 1017 (non-reasoning)"));
  const dated=[historicalExample,currentExample].map(x=>JSON.stringify(x));
  for(const board of [historicalExample,currentExample])for(const row of board.models.filter(r=>/Gemini 4 Hydrogen|DeepSeek V4.1 Flash/.test(r.name))){
    const parsed=splitModelLabel(row.name);assert.equal(formatModelLabel(parsed.name,parsed.effort,row.name),row.name);
  }
  assert.deepEqual([historicalExample,currentExample].map(x=>JSON.stringify(x)),dated);
});

test("dated M4, GLM, Ember, Ergo controls distinguish supported, tool-specific and fixed reasoning",()=>{
  for (const [name,choices,hint] of [
    ["MiniMax-M4",["low","medium","high","xhigh","max"],/默认 max/],
    ["GLM-5.4",["low","high","max"],/ZCode 工具档位（非全部 API 协议/],
    ["Muse Ember 1.1",["minimal","low","medium","high","xhigh","max"],/默认 max/],
    ["Amazon Ergo",[],/固定推理强度/],
    ["amazon.ergo-1.0",[],/固定推理强度/],
  ] as const){
    assert.deepEqual(modelReasoningOptions(name),choices);
    assert.match(documentedConfigurationGroups(name)![0].title,hint);
    const original=name+" (non-thinking)";
    const parsed=splitModelLabel(original);
    assert.equal(formatModelLabel(parsed.name,parsed.effort,original),original);
    assert.match(renderToStaticMarkup(<Form name={original}/>),/当前作者登记原词/);
  }
});

test("ordinary Wonder documented options never imply the subscription Full is its max setting",()=>{
  for(const name of ["Muse Wonder","muse-wonder-1.0"]){
    assert.deepEqual(modelReasoningOptions(name),["minimal","low","medium","high","xhigh","max"]);
    assert.match(documentedConfigurationGroups(name)![0].title,/不代表 Full/);
    assert.doesNotMatch(renderToStaticMarkup(<Form name={name}/>),/当前 max/);
  }
  assert.deepEqual(modelReasoningOptions("Muse Wonder Full"),[]);
  assert.match(documentedConfigurationGroups("Muse Wonder Full")![0].title,/订阅版.*实际配置未核/);
  const historical="Muse Wonder Full (max)",p=splitModelLabel(historical);
  assert.equal(formatModelLabel(p.name,p.effort,historical),historical);
  assert.match(renderToStaticMarkup(<Form name={historical}/>),/当前作者登记原词/);
});
