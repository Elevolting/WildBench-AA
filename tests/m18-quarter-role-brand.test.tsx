import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import * as brand from "../src/app/builder/model-brand";
import * as attribution from "../src/app/builder/model-attribution-mark";
import {QuarterView} from "../src/app/builder/chart-library/comparison-views";
import {readChartDocument} from "../src/shared/charts/chart-document";

test("explicit quarter metric never consults model branding; explicit model and genuine legacy inference retain their legends",t=>{
 const raw={kind:"quarter",title:"合成季度图",description:"原始合成数值",source:"合成",referenceUrl:"#",
  x:{label:"日期",format:"date",scale:"linear",better:"higher",reversed:false},
  y:{label:"耗时（ms）",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:true},
  quarterAggregation:"median",points:[{name:"指标甲",provider:"合成",series:"指标甲",x:Date.UTC(2024,0,1),y:0},
   {name:"指标甲",provider:"合成",series:"指标甲",x:Date.UTC(2024,6,1),y:2}]};
 let calls=0,logo:string|null="fixture.svg";
 t.mock.method(brand,"modelBrand",()=>{calls++;return {logo,color:"#123456"};});
 t.mock.method(attribution,"ModelAttributionMark",({model}:{model:{name:string;provider:string}})=><span data-synthetic-brand={model.provider}>{model.name}</span>);
 const render=(role:"metric"|"model"|undefined)=>{
  calls=0;const s=readChartDocument(JSON.stringify({...raw,seriesRole:role})).spec;if(s.kind!=="quarter")throw Error("fixture");
  const html=renderToStaticMarkup(<QuarterView spec={s}/>);return {html,calls};
 };
 const metric=render("metric"),model=render("model"),inferred=render(undefined);
 assert.equal(metric.calls,0);assert.ok(!metric.html.includes("data-synthetic-brand")&&!metric.html.includes("#123456"));
 assert.equal(model.calls,1);assert.match(model.html,/data-synthetic-brand="合成"/);assert.match(model.html,/#123456/);
 assert.equal(inferred.calls,2);assert.match(inferred.html,/data-synthetic-brand="合成"/);assert.match(inferred.html,/#123456/);
 logo=null;const unbranded=render(undefined);assert.equal(unbranded.calls,1);assert.ok(!unbranded.html.includes("data-synthetic-brand"));
});
