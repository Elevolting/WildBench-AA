import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {AreaBubbleView} from "../src/app/builder/chart-library/area-bubble-view";
import {BandLineView} from "../src/app/builder/chart-library/band-line-view";
import {nativeCoordinatePaper} from "../src/shared/charts/native-coordinate-ticks";
import {observationSvgLayout,observationVectorDefaults} from "../src/shared/charts/native-observation-svg-layout";
import {nativeObservationScene} from "../src/shared/charts/native-observation-svg";
import {nativeVectorPrintPages} from "../src/shared/charts/native-vector-pagination";
import {publicationSvgFontPlan} from "../src/app/builder/studio/publication-svg-fonts";
import {readChartSpec,type ChartMeasure,type AreaBubbleChartSpec,type BandLineChartSpec} from "../src/shared/charts/chart-spec";
const m:ChartMeasure={label:"量",unit:"ms",format:"number",scale:"linear",better:"higher",reversed:false};
const p={left:28,right:472,top:26,bottom:225,font:23,clear:28};
const head={title:"合成",description:"测试",source:"合成",referenceUrl:"#"};
const vals=(t:ReturnType<typeof nativeCoordinatePaper>,dir:"X"|"Y")=>t.ticks.filter(q=>q.dir===dir);
test("reverse, true zero, midpoint and constant domains use the same position as the quantitative marks",()=>{
 const d={minX:-4,maxX:8,minY:-3,maxY:6};
 const t=nativeCoordinatePaper(d,{...m,reversed:true},m,p),xs=vals(t,"X"),ys=vals(t,"Y");
 assert.equal(xs.find(q=>q.value===8)!.ax,p.left);assert.equal(xs.find(q=>q.value===-4)!.ax,p.right);
 assert.equal(xs.find(q=>q.value===0)!.f,2/3);assert.equal(ys.find(q=>q.value===0)!.f,1/3);
 assert.equal(xs.find(q=>q.value===0)!.lines.join(""),"0");
 for(const dir of ["X","Y"] as const){const c=vals(nativeCoordinatePaper({minX:2,maxX:2,minY:4,maxY:4},m,m,p),dir);
   assert.equal(c.length,1);assert.equal(c[0].f,.5);assert.equal(c[0].value,dir==="X"?2:4);}
 const area:AreaBubbleChartSpec={...head,kind:"area-bubble",x:{...m,reversed:true},y:m,measure:m,rows:[
   {id:"private-1",name:"甲",provider:"合成",x:8,y:6,area:4},{id:"private-2",name:"甲",provider:"合成",x:-4,y:-3,area:1}]};
 assert.throws(()=>readChartSpec(JSON.stringify({...area,y:{...area.y,format:"date"}})),/气泡.*线性数值轴/);
 const html=renderToStaticMarkup(<AreaBubbleView spec={area}/>),s=nativeObservationScene(area);
 for(const out of [html,s.markup])for(const [axis,v] of [["X",-4],["X",8],["X",0],["Y",0]])
   assert.ok(out.includes('data-coordinate-tick="'+axis+'" data-scale-value="'+v+'"'));
 // Short numeric gutters must not squeeze the pre-existing 1140-wide vector data rectangle.
 assert.match(s.markup,/<path d="M83 [\d.]+ V[\d.]+ H1057"/);
 assert.doesNotMatch(s.markup,/private-1|private-2/);
});
test("same UTC day keeps unlike milliseconds; interior UTC day boundaries are axis ink, not observations",()=>{
 const dt={...m,unit:"UTC",format:"date" as const},base=Date.UTC(2028,1,29,1,2,3),ds=[4,34,84,124].map(n=>base+n);
 const spec:BandLineChartSpec={...head,kind:"band-line",x:dt,measure:m,rows:ds.map((v,i)=>({id:"utc-"+i,name:"同名",provider:"合成",x:v,low:i-1,value:i===2?null:i,high:i+1,breakBefore:i===3}))};
 assert.throws(()=>readChartSpec(JSON.stringify({...spec,measure:dt})),/纵轴须为数值/);
 const t=nativeCoordinatePaper({minX:ds[0],maxX:ds[3],minY:-1,maxY:4},dt,m,p),xs=vals(t,"X");
 assert.deepEqual(xs.map(q=>q.lines),[["2028-02-29","01:02:03.004Z"],["2028-02-29","01:02:03.124Z"]]);
 const ys=vals(t,"Y");assert.equal(ys.find(q=>q.value===0)!.f,.2);assert.equal(ys.find(q=>q.value===1.5)!.f,.5);
 const html=renderToStaticMarkup(<BandLineView spec={spec}/>),scene=nativeObservationScene(spec);
 for(const f of [html,scene.markup]){assert.ok(f.includes(">01:02:03.004Z</text>"));assert.ok(f.includes(">01:02:03.124Z</text>"));assert.equal((f.match(/data-coordinate-tick="X"/g)||[]).length,2);}
 const long=vals(nativeCoordinatePaper({minX:Date.UTC(2028,1,28),maxX:Date.UTC(2028,2,2),minY:0,maxY:5},dt,m,{...p,right:1200}),"X");
 assert.ok(long.some(q=>q.role==="middle"&&q.value===Date.UTC(2028,1,29)));
 const fractional=vals(nativeCoordinatePaper({minX:.5,maxX:1,minY:1,maxY:1},dt,m,p),"X");assert.deepEqual(fractional[0].lines,["0.5","ms UTC"]);
});
test("adjacent binary64 values, negative tiny values and intentionally incompatible display formats never mislabel the scale",()=>{
 const low=1.0000000000000002,hi=1.0000000000000004;
 const t=nativeCoordinatePaper({minX:low,maxX:hi,minY:-1e-307,maxY:0},{...m,unit:"EUR/task",format:"usd"},m,p);
 const xs=vals(t,"X"),ys=vals(t,"Y");assert.equal(xs.length,2);
 assert.equal(new Set(xs.map(q=>q.lines.join(""))).size,2);
 assert.ok(t.notes.some(n=>n.includes(String(low)))&&t.notes.some(n=>n.includes(String(hi))));
 assert.ok(xs.every(q=>!q.lines.join("").includes("$")));
 assert.notEqual(ys.find(q=>q.value<0)!.lines.join(""),"0");
 const near=nativeCoordinatePaper({minX:-Number.MIN_VALUE,maxX:1,minY:0,maxY:1},m,m,p);
 assert.equal(vals(near,"X").find(q=>q.value===0)!.lane,1);
});
test("one escaped text mark participates in both the actual font-selector corpus and the same unsplit plot atom",()=>{
 const l=observationSvgLayout(observationVectorDefaults),raw="−½刻𠮷<&";
 l.marks(top=>l.textMark(raw,70,top+30,20,"middle"),62);l.stop();
 const scene=l.scene(),one=nativeVectorPrintPages(scene);
 assert.equal(scene.text,raw);assert.equal(scene.printIndex.atoms.length,1);assert.equal(one.length,1);
 assert.ok(one[0].markup.includes("−½刻𠮷&lt;&amp;</text>"));assert.ok(!one[0].markup.includes("𠮷<&"));
 assert.throws(()=>l.textMark(raw,NaN,20,12,"start"));assert.throws(()=>l.textMark(raw,20,20,-1,"end"));
 // No shards available in this adapter. The actual local font selector must
 // see this distinct non-BMP scalar and fail closed; do not claim installed glyph coverage.
 assert.throws(()=>publicationSvgFontPlan(scene.text,[],"https://example.invalid"),/U\+20BB7/);
 assert.ok(scene.text.includes("𠮷"));
});
