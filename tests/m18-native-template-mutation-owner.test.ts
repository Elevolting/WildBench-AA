import assert from "node:assert/strict";
import {test} from "node:test";
import {bindLibrary,joinedHeaders} from "../src/app/builder/work-session-headers";
import {addNativeTemplate,pinNativeTemplateMutation,readNativeTemplateShelf,removeNativeTemplate}
  from "../src/app/builder/chart-library/native-chart-template-shelf";
import {readNativeChartTemplate,nativeTemplateProtocol} from "../src/shared/charts/native-chart-template";

const A="shelf-action-A",B="shelf-action-B";
const payload=readNativeChartTemplate({protocol:nativeTemplateProtocol,shape:{kind:"histogram",edges:[-2,0,3],
  measure:{label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false}},
  appearance:{theme:"aa",paletteMode:"provider",labelPosition:"auto"}});
type Port=NonNullable<Parameters<typeof addNativeTemplate>[5]>;
function locks(beforeGrant:()=>void=()=>{}):Port {
  return {async request(...args:unknown[]){
    assert.deepEqual(args[1],{ifAvailable:true});await Promise.resolve();beforeGrant();
    return (args.at(-1) as (v:{name:string})=>unknown)({name:String(args[0])});
  }} as unknown as Port;
}
test("save and confirmed removal each need the original binding at Web Lock grant; rejoining allows a fresh click, not the old one",async()=>{
  const data=new Map<string,string>();let writes=0,sourceCurrent=true;
  const store={getItem:(key:string)=>data.get(key)??null,setItem:(key:string,raw:string)=>{writes++;data.set(key,raw);}};
  const live=()=>sourceCurrent?joinedHeaders()["X-WildBench-Library"]:undefined,claim=()=>pinNativeTemplateMutation(A,live);
  const current=()=>readNativeTemplateShelf(A,store,live);
  const aba=()=>{bindLibrary(B);bindLibrary(A);};
  try{
    bindLibrary(A);
    const seed=await addNativeTemplate(current(),"保留模板",payload,claim(),store,locks());
    const original=Array.from(data.entries());writes=0;
    await assert.rejects(addNativeTemplate(current(),"追加",payload,claim(),store,locks(aba)),/已切换/);
    assert.deepEqual([writes,[...data]], [0,original]);
    await assert.rejects(removeNativeTemplate(current(),seed.id,claim(),store,locks(aba)),/已切换/);
    assert.deepEqual([writes,[...data]], [0,original]);
    // Keeping the same binding must not inhibit a deliberate edit of the current shelf.
    const added=await addNativeTemplate(current(),"追加",payload,claim(),store,locks(()=>bindLibrary(A)));
    assert.equal(writes,1);assert.deepEqual(current().items.map(row=>row.name),["保留模板","追加"]);
    await assert.rejects(removeNativeTemplate(current(),added.id,claim(),store,locks(()=>{sourceCurrent=false;})),/已切换/);
    assert.equal(writes,1);sourceCurrent=true;
    await removeNativeTemplate(current(),added.id,claim(),store,locks());assert.equal(writes,2);
    assert.deepEqual(current().items,[seed.shelf.items[0]]);
    assert.equal(data.size,1);assert.equal(current().key,seed.shelf.key);
  }finally{bindLibrary();}
});
