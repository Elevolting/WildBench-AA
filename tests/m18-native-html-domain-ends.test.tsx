import assert from "node:assert/strict";
import test from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {AreaBubbleView} from "../src/app/builder/chart-library/area-bubble-view";
import {BandLineView} from "../src/app/builder/chart-library/band-line-view";
import type {ChartMeasure} from "../src/shared/charts/chart-spec";

const m:ChartMeasure={label:"值",format:"number",scale:"linear",reversed:false,better:"higher"};
const about={title:"画布端点",description:"合成",source:"合成",referenceUrl:"#"};
// Data extrema are the independent oracle, not a copy of the component's path constants.
function ends(markup:string, expectedOrder:string[]) {
 const axis=/<path d="M([\d.-]+) ([\d.-]+) V([\d.-]+) H([\d.-]+)"/.exec(markup);
 assert.ok(axis);
 const dots=[...markup.matchAll(/<circle data-observation="([^"]+)" cx="([\d.-]+)" cy="([\d.-]+)"/g)]
   .map(v=>({id:v[1],x:+v[2],y:+v[3]}));
 assert.deepEqual(dots.map(v=>v.id),expectedOrder);
 const [left,top,bottom,right]=axis.slice(1).map(Number);
 assert.deepEqual([left,top,right,bottom],[Math.min(...dots.map(r=>r.x)),Math.min(...dots.map(r=>r.y)),
    Math.max(...dots.map(r=>r.x)),Math.max(...dots.map(r=>r.y))]);
 return {left,top,bottom,right,dots};
}
test("ordinary/pixel-image source uses the same exact quantitative endpoints as the mark layer",()=>{
 for(const xr of [false,true])for(const yr of [false,true]){
   const x={...m,reversed:xr},y={...m,reversed:yr};
   const area=renderToStaticMarkup(<AreaBubbleView spec={{...about,kind:"area-bubble",x,y,measure:m,rows:[
     {id:"a",name:"低",provider:"合成",x:-5,y:1,area:9},{id:"b",name:"高",provider:"合成",x:7,y:6,area:1}]}}/>);
   const band=renderToStaticMarkup(<BandLineView spec={{...about,kind:"band-line",x,measure:y,rows:[
     {id:"b",name:"高",provider:"合成",x:7,low:6,value:6,high:6},{id:"a",name:"低",provider:"合成",x:-5,low:1,value:1,high:1}]}}/>);
   for(const html of [area,band]){
     const {left,top,right,bottom,dots}=ends(html,["a","b"]);
     assert.equal(dots[1].x,xr?left:right);assert.equal(dots[1].y,yr?bottom:top);
   }
 }
});
