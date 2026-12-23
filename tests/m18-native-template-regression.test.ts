import assert from "node:assert/strict";
import {test} from "node:test";
import {defaultChartAppearance,readChartDocument,type ChartDocument} from "../src/shared/charts/chart-document";
import {figurePresets,withFigureFrame} from "../src/shared/figure-style";
import {framePresets} from "../src/shared/figure-frame";
import {createNativeChartTemplate,readNativeChartTemplate,blankFromNativeChartTemplate} from "../src/shared/charts/native-chart-template";
import {readNativeTemplateShelf,addNativeTemplate} from "../src/app/builder/chart-library/native-chart-template-shelf";
const kinds=["histogram","bullet","area-bubble","band-line"] as const;
type Kind=typeof kinds[number];
const ax=(label:string,unit:string,reversed=false)=>({label,unit,format:"number",scale:"linear",better:"lower",reversed,comparisonGroup:"PRIVATE_AXIS_GROUP",componentOf:"PRIVATE_WHOLE"});
const style={...figurePresets[1].style,accent:"#225588",rowColors:[{id:"PRIVATE_ROW_COLOR",color:"#e5d3c1"}],series:[{id:"PRIVATE_SERIES",lineStyle:"dotted",pointShape:"square"}],frame:{...framePresets[1].frame,padding:31,ratio:"1:1",rowEmphasis:[{key:JSON.stringify(["studio","PRIVATE_FRAME_KEY"]),bold:true}]}};
function source(kind:Kind):ChartDocument{
 const info={kind,title:"PRIVATE_TITLE",description:"PRIVATE_DESCRIPTION",source:"PRIVATE_SOURCE",referenceUrl:"https://example.invalid/PRIVATE_URL"};
 const id={id:"PRIVATE_ROW_ID",name:"PRIVATE_DISPLAY",provider:"PRIVATE_PROVIDER"};
 const a=ax("横坐标","ms",true),b=ax("纵坐标","分"),size=ax("面积","项");
 const body=kind==="histogram"?{measure:a,edges:[-2,0,31],rows:[{...id,value:456789}]}:kind==="bullet"?{measure:a,bands:[{low:-2,high:0,label:"低段"},{low:0,high:31,label:"高段"}],rows:[{...id,actual:456789,target:null}]}:kind==="area-bubble"?{x:a,y:b,measure:size,rows:[{...id,x:456789,y:0,area:4}]}:{x:a,measure:b,rows:[{...id,x:456789,low:-3,value:0,high:4,breakBefore:true}]};
 return readChartDocument(JSON.stringify({...info,...body,libraryAppearance:{...defaultChartAppearance,theme:"dark",figureStyle:style}}));
}
function verifyGolden(take:(d:ChartDocument)=>unknown,blank:(template:unknown)=>ChartDocument){
 for(const kind of kinds){
  const a=source(kind),before=JSON.stringify(a),tpl=take(a),frozen=JSON.stringify(tpl);assert.doesNotMatch(frozen,/PRIVATE_|456789|https:\/\/example.invalid/);for(const k of ["rows","points","rowColors","series","rowEmphasis","rankColumns","rankOrder","layouts","annotations","pointLabelOffsets"])assert.ok(!frozen.includes(JSON.stringify(k)+":"),k);
  const b=blank(JSON.parse(frozen));assert.equal(b.spec.kind,kind);if(!("rows" in b.spec))throw Error("wrong native");
  assert.deepEqual(b.spec.rows,[]);assert.doesNotMatch(JSON.stringify(b),/PRIVATE_|456789/);assert.equal(b.appearance.theme,"dark");assert.equal(b.appearance.figureStyle?.accent,"#225588");assert.equal(b.appearance.figureStyle?.frame?.padding,31);
  assert.equal(b.appearance.figureStyle?.frame?.ratio,"1:1");assert.ok(!b.appearance.figureStyle?.rowColors);assert.ok(!b.appearance.figureStyle?.series);assert.ok(!b.appearance.figureStyle?.frame?.rowEmphasis);
  if(b.spec.kind==="histogram")assert.deepEqual(b.spec.edges,[-2,0,31]);
  if(b.spec.kind==="bullet")assert.deepEqual(b.spec.bands,[{low:-2,high:0,label:"低段"},{low:0,high:31,label:"高段"}]);
  const axisNames=kind==="area-bubble"?["x","y","measure"]:kind==="band-line"?["x","measure"]:["measure"];
  for(const key of axisNames){const old=Reflect.get(a.spec,key) as Record<string,unknown>;const fresh:unknown=Reflect.get(b.spec,key);assert.deepEqual(fresh,Object.fromEntries(["label","unit","format","scale","better","reversed"].map(k=>[k,old[k]])));}
  assert.throws(()=>readChartDocument(JSON.stringify(b.spec))); // empty template is not itself a saved work
  const r={id:"fresh-row",name:"新数据",provider:"新厂商",...(kind==="histogram"?{value:0}:kind==="bullet"?{actual:0,target:null}:kind==="area-bubble"?{x:0,y:1,area:null}:{x:0,low:0,value:null,high:2})};
  const entered=readChartDocument(JSON.stringify({...b.spec,rows:[r],libraryAppearance:b.appearance}));assert.ok("rows" in entered.spec);assert.deepEqual(entered.spec.rows,[r]);
  assert.equal(JSON.stringify(a),before);const separate=blank(tpl);if(separate.spec.kind==="histogram")separate.spec.edges[0]=-99;assert.equal(JSON.stringify(tpl),frozen);assert.deepEqual(blank(tpl),b);
 }

 const styled=source("histogram"),frame=styled.appearance.figureStyle!.frame!;
 const only={...styled,appearance:{...defaultChartAppearance,figureStyle:withFigureFrame(undefined,frame)}};
 const b=blank(take(only));assert.equal(b.appearance.figureStyle?.frame?.padding,31);assert.ok(!b.appearance.figureStyle?.frame?.rowEmphasis);assert.deepEqual(b.appearance.figureStyle?.applied,[]);
}

test("four saved native source shapes create clean new blank drafts; template appearance and chart structure survive without author text, measurements or local identities",()=>{
 verifyGolden(createNativeChartTemplate, raw=>blankFromNativeChartTemplate(readNativeChartTemplate(raw)));
});
test("corrupt template bodies never become a new work; blank geometry, axes and styles belong only to the copy",()=>{
 for(const kind of kinds){const original=readNativeChartTemplate(createNativeChartTemplate(source(kind))),snapshot=JSON.stringify(original),b=blankFromNativeChartTemplate(original);
 if(b.spec.kind==="histogram")b.spec.edges[0]=-78;
 if(b.spec.kind==="bullet")b.spec.bands[0].label="改动";
 if(b.spec.kind==="area-bubble")b.spec.x.label="改动";
 if(b.spec.kind==="band-line")b.spec.measure.label="改动";
 if(b.appearance.figureStyle?.frame)b.appearance.figureStyle.frame.padding=46;
 assert.equal(JSON.stringify(original),snapshot);assert.notEqual(JSON.stringify(blankFromNativeChartTemplate(original)),JSON.stringify(b));}
 for(const malformed of [null,[],"",{}, {kind:"column"}])assert.throws(()=>readNativeChartTemplate(malformed));
});
test("named structural shelves are explicit and library-local; reads do not create records, stale or switched writers cannot change another shelf",async()=>{
 const map=new Map<string,string>();let writes=0;
 const store={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{writes++;map.set(k,v);}} as Storage;
 const locks={async request(...args:unknown[]){const cb=args.at(-1) as (v:object)=>unknown;return cb({name:String(args[0])});}} as unknown as NonNullable<Parameters<typeof addNativeTemplate>[5]>;
 const A=()=>readNativeTemplateShelf("isolated-A",store),B=()=>readNativeTemplateShelf("isolated-B",store);
 const old=A(),aDoc=source("histogram"),bDoc=source("bullet");const a=createNativeChartTemplate(aDoc),b=createNativeChartTemplate(bDoc),aBytes=JSON.stringify(aDoc),bBytes=JSON.stringify(bDoc);
 assert.equal(A().items.length+B().items.length,0);assert.equal(writes,0);
 const x=await addNativeTemplate(old,"同名样式",a,()=>"isolated-A",store,locks),y=await addNativeTemplate(B(),"同名样式",b,()=>"isolated-B",store,locks);
 assert.notEqual(x.id,y.id);assert.equal(A().items.length,1);assert.equal(B().items.length,1);assert.equal(A().items[0].id,x.id);assert.equal(B().items[0].id,y.id);
 const saved=[...map.entries()];await assert.rejects(()=>addNativeTemplate(old,"过期",b,()=>"isolated-A",store,locks));
 await assert.rejects(()=>addNativeTemplate(A(),"跨库",a,()=>"isolated-B",store,locks));assert.deepEqual([...map.entries()],saved);
 let allow!:()=>void,started!:()=>void;const wait=new Promise<void>(r=>allow=r),queued=new Promise<void>(r=>started=r);let current="isolated-A";
 const held={async request(...args:unknown[]){started();await wait;return (args.at(-1) as (v:object)=>unknown)({name:String(args[0])});}} as unknown as typeof locks;
 const pending=addNativeTemplate(A(),"排队后换库",a,()=>current,store,held);await queued;current="isolated-B";allow();await assert.rejects(pending);assert.deepEqual([...map.entries()],saved);
 assert.equal(JSON.stringify(aDoc),aBytes);assert.equal(JSON.stringify(bDoc),bBytes);for(const raw of map.values())assert.doesNotMatch(raw,/PRIVATE_|456789/);
});
