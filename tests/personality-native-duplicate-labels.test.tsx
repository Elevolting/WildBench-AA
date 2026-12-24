import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PersonalityView } from "../src/app/builder/chart-library/personality-views";
import { ChartChoices } from "../src/app/builder/chart-library/chart-preview";
import { readChartDocument } from "../src/shared/charts/chart-document";

function read(kind:"fingerprint"|"trait-elo"|"personality-ranking"){
  const axes=["原指标甲","原指标乙"].map(label=>({label,better:"higher",format:"number",scale:"linear",reversed:false}));
  const source={kind,title:"原作者题",description:"作者说明",source:"合成来源",referenceUrl:"#",measures:axes,
    ...(kind==="personality-ranking"?{weights:[1,0]}:{}),
    rows:[{name:"同名",provider:"同厂",group:"原始甲组",values:[0,null]},
      {name:"同名",provider:"同厂",group:"原始乙组",values:[400,20]},
      {name:"不同名",provider:"同厂",group:"原始其他组",values:[70,39]}]};
  const {spec}=readChartDocument(JSON.stringify(source));
  if(!("measures" in spec)||spec.kind==="benchmark-editions")throw new Error("metric fixture");
  return spec;
}

test("native Gallery fingerprint dropdown and active marker disambiguate original same-name positions without shifting option values",()=>{
  const spec=read("fingerprint");
  const html=renderToStaticMarkup(<ChartChoices.Provider value={{mismatch:false,values:{fingerprint:1},change:()=>{}}}>
    <PersonalityView spec={spec}/>
  </ChartChoices.Provider>);
  assert.match(html,/<option value="0">同名 · 原始甲组 · 本作品第 1 条<\/option>/);
  assert.match(html,/<option value="1" selected="">同名 · 原始乙组 · 本作品第 2 条<\/option>/);
  assert.match(html,/<option value="2">不同名<\/option>/);
  assert.equal((html.match(/同名 · 原始乙组 · 本作品第 2 条/g)??[]).length,2);
  assert.ok(!html.includes("原始其他组 · 本作品第 3 条"));
});

test("native Elo texture note keeps original row identity as sides swap, and sorted rank shows source positions not result ranks",()=>{
  const elo=renderToStaticMarkup(<ChartChoices.Provider value={{mismatch:false,values:{first:1,second:0},change:()=>{}}}>
    <PersonalityView spec={read("trait-elo")}/>
  </ChartChoices.Provider>);
  assert.ok(elo.includes("同名 · 原始甲组 · 本作品第 1 条 使用斜纹")&&elo.includes("同名 · 原始乙组 · 本作品第 2 条 使用点纹"));
  assert.ok(elo.includes("A · 同名 90.9%")&&elo.includes("9.1% B · 同名")&&elo.includes("原指标乙：缺测"));
  const rank=renderToStaticMarkup(<PersonalityView spec={read("personality-ranking")}/>);
  const indexSecond=rank.indexOf("同名 · 原始乙组 · 本作品第 2 条");
  const indexFirst=rank.indexOf("同名 · 原始甲组 · 本作品第 1 条");
  assert.ok(indexSecond>=0&&indexFirst>indexSecond);
  assert.ok(rank.includes("100.0 百分位")&&rank.includes("1.0 百分位"));
  for(const value of ["privateOrigin","rawSha256","sourceRowId","personality-row-"]) assert.ok(!elo.includes(value)&&!rank.includes(value));
});
