import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { readBulletBands, bulletScale } from "../src/shared/charts/bullet";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { BulletView } from "../src/app/builder/chart-library/bullet-view";

const bands=[{low:-2,high:0,label:"负区间"},{low:0,high:5,label:"中段"},{low:5,high:10,label:"末段"}];
const rows=([[0,null],[null,0],[-3,25],[null,null],[0,0]] as const).map(([actual,target],i)=>({id:"r"+i,name:"同名",provider:"合成",actual,target}));
function fixture(reversed=false){return {kind:"bullet",title:"独立目标",description:"合成测试",source:"合成",referenceUrl:"#",measure:{label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed},rows,bands};}
test("named bands meet at exactly one boundary, never overlap, gap or silently reorder",()=>{
 assert.deepEqual(readBulletBands(bands),bands);assert.deepEqual(readBulletBands(bands.slice(1,2)),[bands[1]]);
 for(const invalid of [[],[bands[0],{...bands[1],low:-Number.MIN_VALUE}],[bands[0],{...bands[1],low:Number.MIN_VALUE}],[bands[0],bands[0]],[{low:0,high:0,label:"点"}],[{low:1,high:0,label:"反"}],[{low:0,high:1,label:" "}],Array.from({length:9},(_,i)=>({low:i,high:i+1,label:"段"}))])assert.throws(()=>readBulletBands(invalid));
});
test("shared scale contains negative actual and positive target beyond named bands; reversal only mirrors positions",()=>{
 const normal=bulletScale(bands,rows,false),reverse=bulletScale(bands,rows,true);
 for(const scale of [normal,reverse])assert.deepEqual([scale.low,scale.high],[-3,25]);
 for(const x of [-3,-2,0,5,10,25]){assert.equal(normal.at(x),(x+3)/28);assert.equal(reverse.at(x),(25-x)/28);}
 const positive=bulletScale([{low:7,high:8,label:"单段"}],[{actual:null,target:null}],false);assert.deepEqual([positive.low,positive.high],[0,8]);
});
test("real renderer distinguishes actual zero, target zero, null, coincident markers and an out-of-band target in both directions",()=>{
 for(const reversed of [false,true]){
 const {spec}=readChartDocument(JSON.stringify(fixture(reversed)));if(spec.kind!=="bullet")throw Error("wrong kind");const html=renderToStaticMarkup(<BulletView spec={spec}/>);assert.ok(html.includes("耗时（ms）"));assert.ok(html.includes("越低越好"));assert.ok(html.includes(reversed?"横轴反向":"横轴正向"));
 const byId=Object.fromEntries([...html.matchAll(/<li[^>]*data-bullet-row="([^"]+)"[^>]*>([\s\S]*?)<\/li>/g)].map(x=>[x[1],x[2]]));assert.equal(Object.keys(byId).length,5);
 const marks=(id:string)=>[...byId[id].matchAll(/data-mark="([^"]+)"/g)].map(x=>x[1]);assert.deepEqual(marks("r0"),["actual-zero"]);assert.deepEqual(marks("r1"),["target"]);assert.deepEqual(marks("r2"),["actual","target"]);assert.deepEqual(marks("r3"),[]);assert.deepEqual(marks("r4"),["actual-zero","target"]);
 assert.ok(byId.r0.includes("实际 0 · 目标 缺测"));assert.ok(byId.r1.includes("实际 缺测 · 目标 0"));assert.ok(byId.r2.includes("实际 -3 · 目标 25"));assert.ok(byId.r2.includes('d="M'+(reversed?6:634)+' 2 V30'));
 }
});
test("same-name reorder and one edited target persist by stable ID, original bytes survive; ambiguous data rejects",()=>{
 const orig=fixture(),before=JSON.stringify(orig);const changed={...orig,rows:[{...rows[1],target:7},rows[0],...rows.slice(2)]};
 const reopen=readChartDocument(serializeChartDocument(readChartDocument(JSON.stringify(changed))));if(reopen.spec.kind!=="bullet")throw Error("wrong kind");
 assert.deepEqual(reopen.spec.rows.map(r=>[r.id,r.actual,r.target]),[["r1",null,7],["r0",0,null],["r2",-3,25],["r3",null,null],["r4",0,0]]);assert.equal(JSON.stringify(orig),before);
 for(const bad of [[rows[0],rows[0]],[{...rows[0],actual:undefined}],[{...rows[0],target:"0"}],[{...rows[0],id:""}]])assert.throws(()=>readChartDocument(JSON.stringify({...orig,rows:bad})));
});
