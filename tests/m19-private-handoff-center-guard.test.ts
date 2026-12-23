import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {runInNewContext} from "node:vm";
import ts from "typescript";

function source(path:string,find:(n:ts.Node)=>ts.Node|undefined){
  const tree=ts.createSourceFile(path,readFileSync(path,"utf8"),ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX);
  let match:ts.Node|undefined;
  function visit(n:ts.Node){const x=find(n);if(x){assert.equal(match,undefined);match=x;}ts.forEachChild(n,visit);}
  visit(tree);assert.ok(match);return match.getText(tree);
}
const refresh=source("src/app/builder/studio/work-hub.tsx",n=>ts.isFunctionDeclaration(n)&&n.name?.text==="refreshPrivateHandoff"?n:undefined);
const created=source("src/app/builder/studio/work-center.tsx",n=>ts.isJsxAttribute(n)&&n.name.getText()==="created"&&n.initializer&&ts.isJsxExpression(n.initializer)?n.initializer.expression:undefined);
function load(text:string,scope:Record<string,unknown>){
  const js=ts.transpileModule("("+text+")",{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
  return runInNewContext(js,scope,{timeout:1000,contextCodeGeneration:{strings:false,wasm:false}});
}
test("late private handoff directory response cannot replace the current editor; only the verified directory is selected",async()=>{
  for(const cancel of [true,false]){
    let active=true,release!:()=>void,started=0,editorSwitches=0,updates=0,selections=0;
    const hold=new Promise<void>(ok=>{release=ok;});const dialog={open:true};
    const target={id:"handoff-synthetic",kind:"matrix",trashed:false};
    const call=load(refresh,{library:{identity:{id:"B"}},modal:{current:dialog},joinedHeaders:()=>({"X-WildBench-Library":"B"}),
      workClient:{directory:async (id:unknown,mode:string)=>{assert.equal(id,undefined);assert.equal(mode,"list");started++;await hold;return {items:[target]};}},
      setActive:()=>editorSwitches++,setItems:()=>updates++,WorkConflict:Error});
    const onCreated=load(created,{refreshPrivateHandoff:call,selectCreated:(id:string,action:string)=>{assert.equal(id,target.id);assert.equal(action,"import");selections++;}});
    const done=onCreated(target.id,()=>active);assert.equal(started,1);if(cancel)active=false;release();await done;
    assert.equal(editorSwitches,0);assert.equal(updates,cancel?0:1);assert.equal(selections,cancel?0:1);
  }
});
