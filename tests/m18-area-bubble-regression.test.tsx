import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {areaBubbleExample} from "../src/app/builder/chart-library/area-bubble-example";
import {AreaBubbleView} from "../src/app/builder/chart-library/area-bubble-view";
import {bubbleProjection} from "../src/shared/charts/area-bubble";
import {nativeObservationScene} from "../src/shared/charts/native-observation-svg";
import {histogramNativeSvg} from "../src/shared/charts/histogram-native-svg";
import {nativeVectorPrintPages} from "../src/shared/charts/native-vector-pagination";
import {parseObservationTable,bulletColumns,bubbleColumns} from "../src/shared/charts/native-observation-table";
import {readChartDocument,serializeChartDocument} from "../src/shared/charts/chart-document";

const rows=([[2,3,1],[2,3,4],[0,0,0],[null,99,100],[100,null,200],[88,88,null]] as const).map(([x,y,area],i)=>({id:"p"+i,name:"同名",provider:"合成",x,y,area}));
test("bubble areas scale 1:4 at identical coordinates; both axes mirror independently; omitted rows neither stretch domains nor rescale circles",()=>{
 for(const xr of [false,true])for(const yr of [false,true]){const p=bubbleProjection(rows,xr,yr);
 assert.deepEqual(p.domain,{minX:0,maxX:2,minY:0,maxY:3});assert.equal(p.omitted,3);assert.equal(p.maxArea,4);
 assert.deepEqual(p.points.map(a=>[a.row.id,a.x,a.y,a.radius]),[["p0",+!xr,+!yr,.5],["p1",+!xr,+!yr,1],["p2",+xr,+yr,0]]);}
 const p=bubbleProjection([rows[0]],false,true);assert.deepEqual([p.points[0].x,p.points[0].y],[.5,.5]);assert.equal(bubbleProjection([rows[3]],false,false).domain,null);
 assert.ok(bubbleProjection([{...rows[0],area:Number.MIN_VALUE},{...rows[1],area:1e15}],false,false).points[0].radius>0);
});
test("real bubble rendering paints separate circles, explicit zero cross and all original records; import rejects invalid area without losing missing values",()=>{
 const raw={...areaBubbleExample.spec,rows},doc=readChartDocument(JSON.stringify(raw));const reopened=readChartDocument(serializeChartDocument(doc));assert.deepEqual(reopened,doc);if(reopened.spec.kind!=="area-bubble")throw Error("wrong kind");assert.deepEqual(reopened.spec.rows,rows);
 const html=renderToStaticMarkup(<AreaBubbleView spec={reopened.spec}/>);const circles=[...html.matchAll(/<circle data-observation="([^"]+)"[^>]*?\sr="([^"]+)"/g)].map(m=>[m[1],+m[2]]);assert.deepEqual(circles,[["p1",21],["p0",10.5]]);assert.ok(html.includes('data-observation="p2" data-zero="true"'));assert.equal((html.match(/<th role="rowheader" scope="row">/g)||[]).length,6);assert.ok(html.includes("共 6 条 · 已绘 3 条 · 缺项未绘 3 条"));assert.ok(html.includes("批次规模（项）"));
 for(const bad of [[{...rows[0],area:-Number.MIN_VALUE}],[{...rows[0],area:undefined}],[rows[0],rows[0]]])assert.throws(()=>readChartDocument(JSON.stringify({...raw,rows:bad})));
});
test("all drawable areas zero means crosses, not a largest circle; omitted raw area is still shown",()=>{
 const absent={id:"omitted",name:"同名",provider:"合成",x:null,y:7,area:100};
 const zero={id:"first",name:"同名",provider:"合成",x:2,y:3,area:0};
 const cases=[{rows:[zero,{...zero,id:"second",x:4},absent],crosses:2,circles:0},
   {rows:[zero,{...zero,id:"second",area:4},absent],crosses:1,circles:1},
   {rows:[absent],crosses:0,circles:0}];
 const plain=(s:string)=>s.replace(/<[^>]*>/g,"").replace(/\s+/g,"");
 for(const c of cases){
   const doc=readChartDocument(JSON.stringify({...areaBubbleExample.spec,rows:c.rows})),s=doc.spec;
   if(s.kind!=="area-bubble")throw Error("wrong kind");
   const frozen=serializeChartDocument(doc),paper=renderToStaticMarkup(<AreaBubbleView spec={s}/>);
   const scene=nativeObservationScene(s),svg=histogramNativeSvg(scene,[]),printed=nativeVectorPrintPages(scene).map(p=>histogramNativeSvg(p,[])).join("");
   const count=c.crosses+c.circles,onlyZero=count>0&&c.circles===0;
   for(const [i,out] of [paper,svg,printed].entries()){
     const text=plain(out);
     assert.equal(text.includes("所有可绘观测的面积均为0，以十字表示；没有正面积圆"),onlyZero);
     assert.equal(text.includes(i===0?"最大圆面积对应":"最大已绘面积量"),c.circles>0);
     if(c.circles)assert.ok(text.includes(i===0?"最大圆面积对应4":"最大已绘面积量4"));
     assert.equal(text.includes("当前没有坐标与面积都齐全的观测"),count===0);
     assert.ok(text.includes(i===0?`共${c.rows.length}条·已绘${count}条·缺项未绘1条`:`全部${c.rows.length}·已绘${count}·缺项未绘1`));
     assert.ok(text.includes(i===0?"X缺测Y7面积100":"X缺测·Y7·面积100"));
     assert.equal((out.match(/<circle\b/g)||[]).length,c.circles);
     assert.equal((out.match(i===0?/data-zero="true"/g:/v8" fill="none"/g)||[]).length,c.crosses);
   }
   assert.deepEqual(readChartDocument(frozen),doc);assert.equal(serializeChartDocument(doc),frozen);assert.deepEqual(s.rows,c.rows);
 }
});

test("native TSV preserves three distinct roles, negative coordinates, missing trailing field and duplicate names; ignores no impossible area or malformed row",()=>{
 const input="名称\t厂商\tX 值\tY 值\t面积量\r\n同名\t合成\t−２\t０\t1\r\n同名\t合成\t0\t\t\r\n";assert.deepEqual(parseObservationTable(input,bubbleColumns).map(r=>r.values),[[-2,0,1],[0,null,null]]);
 assert.deepEqual(parseObservationTable("同名\t合成\t０\t\n同名\t合成\t\t0",bulletColumns).map(r=>r.values),[[0,null],[null,0]]);
 for(const bad of ["同名\t合成\t0\t0\t-1","同名\t合成\t0\t0\t1e-400","同名\t合成\t0\t0","同名\t合成\t0\t0\t4\textra"])assert.throws(()=>parseObservationTable(bad,bubbleColumns));
});

test("narrow area cards keep one semantic table with original bilingual channel labels and independently keyed rows",()=>{
 const spec=readChartDocument(JSON.stringify({...areaBubbleExample.spec,rows})).spec;
 if(spec.kind!=="area-bubble")throw Error("wrong kind");
 Object.assign(spec.x,{label:"分任务的欧元估算总成本",unit:"EUR/task"});
 Object.assign(spec.y,{label:"单次计算所需毫秒（阶段一）",unit:"ms/次"});
 Object.assign(spec.measure,{label:"按百万输入 token 的美元预算",unit:"USD/1M tokens"});
 const html=renderToStaticMarkup(<AreaBubbleView spec={spec}/>), detail=html.match(/<table\b[^>]*data-png-measure-table=""[\s\S]+?<\/table>/)?.[0];
 assert.ok(detail); const heads=[...detail.matchAll(/<th role="columnheader"[^>]*>([\s\S]+?)<\/th>/g)].map(m=>m[1].replace(/<[^>]+>/g,""));
 assert.deepEqual(heads,["名称 · 厂商","X · 分任务的欧元估算总成本（EUR/task）","Y · 单次计算所需毫秒（阶段一） · 登记单位：ms/次","面积 · 按百万输入 token 的美元预算（USD/1M tokens）"]);
 assert.equal((detail.match(/role="rowheader" scope="row">同名 · 合成/g)||[]).length,rows.length);
 for(const key of ["X","Y","面积"])assert.equal(detail.split('aria-hidden="true">'+key+"</span>").length-1,rows.length);
 assert.equal((detail.match(/role="cell"/g)||[]).length,rows.length*3);
});
