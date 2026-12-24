import { createRequire } from "node:module";
import type { ComponentType } from "react";
import type { Props as ContainerProps } from "recharts/types/component/ResponsiveContainer";
import assert from "node:assert/strict";
import {test} from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {QuarterView} from "../src/app/builder/chart-library/comparison-views";
import * as proof from "../src/app/builder/chart-library/quarter-axis-proof";
import {readChartDocument} from "../src/shared/charts/chart-document";

test("short metric keeps its registered caption in full AND automatic axes without moving the data; legacy remains unchanged",t=>{
 const raw={kind:"quarter",title:"合成",description:"隔离合成",source:"合成",referenceUrl:"#",
  x:{label:"日期",format:"date",scale:"linear",better:"higher",reversed:false},
  y:{label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:true},
  quarterAggregation:"median",points:[[Date.UTC(2024,0,1),0],[Date.UTC(2024,2,31),2],[Date.UTC(2024,6,1),0],[Date.UTC(2024,9,1),2]]
    .map(([x,y])=>({name:"合成指标",series:"合成指标",provider:"合成",x,y}))};
 // Use the installed Recharts engine, controlling only its SSR viewport and the requested mode.
 // This does not claim that a real browser has completed the automatic -> full transition.
 const rc: { ResponsiveContainer: ComponentType<ContainerProps> } = createRequire(__filename)("recharts/lib/component/ResponsiveContainer");
 const original = rc.ResponsiveContainer;
 rc.ResponsiveContainer = function FixedViewport(props: ContainerProps) {
   return createElement(original, { ...props, initialDimension: { width: 1010, height: 365 } });
 };
 t.after(()=>{rc.ResponsiveContainer=original});
 let full=false;t.mock.method(proof,"useQuarterAxes",()=>({plot:{current:null},full}));
 const read=(role:"metric"|undefined)=>{
  const s=readChartDocument(JSON.stringify({...raw,seriesRole:role})).spec;
  if(s.kind!=="quarter")throw Error("quarter");
  const svg=renderToStaticMarkup(<QuarterView spec={s}/>),labels=Array.from(svg.matchAll(/(<text\b[^>]*>)([\s\S]*?)<\/text>/g))
    .filter(m=>!m[1].includes("data-q-probe")).map(m=>({tag:m[1],text:m[2].replace(/<[^>]*>/g,"")}));
  const first=labels.find(n=>n.text==="2024 Q1"),caption=labels.find(n=>n.tag.includes("recharts-label"));
  assert.ok(first&&caption);
  const tickY=Number(first.tag.match(/ y="([^"]+)"/)?.[1]);
  assert.match(svg,/ d="M85,164ZM683,15L982,313"/);return [tickY,caption.text];
 };
 const auto=read("metric");full=true;const fixed=read("metric");full=false;const old=read(undefined);
 assert.deepEqual(old,[321,"耗时"]);assert.deepEqual(auto,[327,"耗时（ms）"]);assert.deepEqual(fixed,auto);
 // Actual Chromium boxes from the 1010x365 R19 surface, relative to its top.
 // OLD: Q1 and bottom-Y overlap 7 x 1.91748046875 CSS px. With real engine's
 // +6 text displacement their gap is >4px; never relax the 0.75px proof rule.
 const oldQ1Top=318.1650390625,lastYBottom=320.08251953125;
 assert.equal(lastYBottom-oldQ1Top,1.91748046875);
 assert.equal(oldQ1Top+(Number(fixed[0])-Number(old[0]))-lastYBottom,4.08251953125);
});
