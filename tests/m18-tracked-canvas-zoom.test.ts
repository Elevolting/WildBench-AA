import assert from "node:assert/strict";
import {test} from "node:test";
import {trackCanvasZoom} from "../src/app/builder/tracked-canvas-zoom";
import {createSavedWorkViews,savedViewOwnerKey,type ViewOwner} from "../src/app/builder/saved-work-view";

const fit=.471875,numeric=fit*Math.exp(.13);
function subject(id="A",lib="private-fixture",version=2):ViewOwner{return {editor:"gallery-chart",joinedLibrary:lib,displayWork:id,source:"saved",confirmed:{library:lib,id,version}};}
function fixture(){
 let raw:string|null=null,writes=0;
 const local={getItem:()=>raw,setItem:(_key:string,v:string)=>{raw=v;writes++;}};
 const prefs=createSavedWorkViews(()=>local),owner=subject(),key=savedViewOwnerKey(owner)!;
 const zoom=trackCanvasZoom((o,c)=>prefs.recordUserChange(o,{canvas:c}));
 prefs.recordUserChange(owner,{panel:"json",canvas:{mode:"window",left:0,top:0}});
 return {zoom,owner,key,local,writes:()=>writes,prefs};
}
test("R19 fit 47% -> trusted numerical 54%: persist only the actually placed anchor and retain the panel",()=>{
 const {zoom,owner,key,local,writes,prefs}=fixture();
 zoom.bind(key,undefined,true);
 const stale=zoom.begin("wheel",true,true);zoom.target(stale,fit,numeric);
 zoom.bind(key,owner,false);zoom.placed(stale,numeric,0,28,true);assert.equal(writes(),1);
 const id=zoom.begin("wheel",true,true);zoom.target(id,fit,numeric);
 assert.equal(writes(),1);assert.deepEqual(prefs.read(owner)?.canvas,{mode:"window",left:0,top:0});
 zoom.placed(id,"window",0,0,true);assert.equal(writes(),1);
 zoom.placed(id,numeric,0,28,true);zoom.placed(id,numeric,0,999,true);
 assert.equal(numeric,.5373846433813059);assert.equal(writes(),2);
 assert.deepEqual(createSavedWorkViews(()=>local).read(owner),{panel:"json",canvas:{mode:numeric,left:0,top:28}});
});
test("untrusted, zero displacement, no geometry, wrong mount, owner/revision change and A→B→A never write",()=>{
 const {zoom,owner,key,writes}=fixture(),other=subject("B","other-lib");
 const arm=()=>{const id=zoom.begin("wheel",true,true);zoom.target(id,fit,numeric);return id;};
 zoom.bind(key,owner,false);
 for(const [trusted,ready] of [[false,true],[true,false]]){const id=zoom.begin("wheel",trusted,ready);zoom.target(id,fit,numeric);zoom.placed(id,numeric,0,28,true);}
 let id=zoom.begin("wheel",true,true);zoom.target(id,fit,fit);zoom.placed(id,fit,0,28,true);
 id=arm();zoom.placed(id,numeric,0,28,false);zoom.placed(id,numeric,0,28,true);
 for(const [mount,o,pending] of [[key,undefined,true],[key,other,false],[key,{...owner,source:"preview"},false],
    [key,{...owner,confirmed:undefined},false],[key,subject("A","private-fixture",3),false],[savedViewOwnerKey(other),other,false]] as const){
   zoom.bind(key,owner,false);id=arm();zoom.bind(mount,o,pending);zoom.bind(key,owner,false);zoom.placed(id,numeric,0,28,true);
 }
 id=arm();zoom.reset();zoom.placed(id,numeric,0,28,true);assert.equal(writes(),1);
});
test("pinch saves once after BOTH a real change placed its anchor AND touchend; cancellation/translation never write",()=>{
 const {zoom,owner,key,writes,prefs}=fixture();zoom.bind(key,owner,false);
 const begin=()=>zoom.begin("pinch",true,true);
 let id=begin();zoom.target(id,fit,numeric);zoom.placed(id,numeric,7,19,true);assert.equal(writes(),1);
 zoom.placed(id,numeric,9,21,true);zoom.endPinch(id,false);assert.equal(writes(),1);
 id=begin();zoom.placed(id,fit,9,16,true);zoom.endPinch(id,true);assert.equal(writes(),1);
 id=begin();zoom.target(id,fit,numeric);zoom.placed(id,numeric,1,16,true);
 zoom.target(id,numeric,.68);zoom.endPinch(id,true);assert.equal(writes(),1);
 zoom.placed(id,.68,6,31,true);assert.equal(writes(),2);assert.deepEqual(prefs.read(owner)?.canvas,{mode:.68,left:6,top:31});
 id=begin();zoom.target(id,.68,.71);zoom.placed(id,.71,2,30,true);zoom.placed(id,.71,1,27,true);zoom.endPinch(id,true);zoom.endPinch(id,true);
 assert.equal(writes(),3);assert.deepEqual(prefs.read(owner)?.canvas,{mode:.71,left:1,top:27});
});
