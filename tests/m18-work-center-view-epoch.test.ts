import {test} from "node:test";
import assert from "node:assert/strict";
import {bindLibrary,joinedHeaders,pinWorkCenterView} from "../src/app/builder/work-session-headers";
import {createSavedWorkViews,savedViewOwnerKey} from "../src/app/builder/saved-work-view";
import {trackCanvasZoom} from "../src/app/builder/tracked-canvas-zoom";
import {watchNaturalCanvasScroll} from "../src/app/builder/natural-canvas-scroll";
import {workDirectoryConfirmsChart,workNativeCanvasOwner} from "../src/app/builder/studio/work-native-chart-canvas-owner";

test("delayed WorkCenter native scroll and already-armed zoom cannot outlive A→B→A without relying on a React render",()=>{
  type ScrollEvent = { type: string; isTrusted: boolean; target: Surface };
  class Surface {
    clientWidth=858;clientHeight=455;scrollWidth=858;scrollHeight=1000;scrollLeft=0;scrollTop=0;
    callbacks=new Map<string,Set<(e:ScrollEvent)=>void>>();
    addEventListener(n:string,f:(e:ScrollEvent)=>void){if(!this.callbacks.has(n))this.callbacks.set(n,new Set());this.callbacks.get(n)!.add(f);}
    removeEventListener(n:string,f:(e:ScrollEvent)=>void){this.callbacks.get(n)?.delete(f);}
    matches(){return false;}contains(t:unknown){return t===this;}
    fire(n:string,props:Record<string,unknown>={}){for(const f of this.callbacks.get(n)??[]) f({isTrusted:true,type:n,target:this,...props});}
  }
  const original=joinedHeaders()["X-WildBench-Library"],g=["window","Element"].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)] as const),
    host=new Surface(),id="same-work",L="fixture-A",V=2;
  Object.defineProperty(globalThis,"window",{configurable:true,value:host});
  Object.defineProperty(globalThis,"Element",{configurable:true,value:Surface});
  try{
    for(const op of ["same","leave","aba","edit"]){
      bindLibrary(L);
      const pin=pinWorkCenterView(L);let edit=0;
      const o=workNativeCanvasOwner(L,joinedHeaders()["X-WildBench-Library"],
        workDirectoryConfirmsChart(L,L,[{kind:"chart",id,trashed:false,version:V}],id,V),id,id,V,true,false,()=>pin()&&edit===0)!;
      const key=savedViewOwnerKey(o)!;let text:string|null=null,writes=0;
      const prefs=createSavedWorkViews(()=>({getItem:()=>text,setItem:(_key:string,v:string)=>{text=v;writes++}}));
      const target=new Surface(),watch=watchNaturalCanvasScroll(target as unknown as HTMLElement,()=>true,
        (left,top)=>prefs.recordUserChange(o,{canvas:{mode:"actual",left,top}})),
        zoom=trackCanvasZoom((owner,canvas)=>prefs.recordUserChange(owner,{canvas}));
      // Real native-listener state machine: the pending callback is legitimate;
      // no new render/callback produces a replacement authority before final delivery.
      target.fire("wheel",{deltaY:32,deltaX:0,deltaMode:0});
      target.scrollTop=28;target.fire("scroll");
      zoom.bind(key,o,false);const gesture=zoom.begin("wheel",true,true);zoom.target(gesture,.47,.54);
      if(op==="leave"||op==="aba")bindLibrary("fixture-B");if(op==="aba")bindLibrary(L);
      if(op==="edit")edit++;if(op==="same")bindLibrary(L); // no-op binding must not revoke.
      watch.stop();zoom.placed(gesture,.54,0,28,true);watch.dispose();
      if(op==="same"){
        assert.equal(writes,2);assert.deepEqual(prefs.read(o)?.canvas,{mode:.54,left:0,top:28});
      }else{assert.equal(writes,0);assert.equal(text,null);assert.equal(savedViewOwnerKey(o),undefined);assert.equal(prefs.read(o),undefined);}
    }
    bindLibrary("fixture-B");const wrong=pinWorkCenterView(L);bindLibrary(L);assert.equal(wrong(),false);
    const fresh=pinWorkCenterView(L);assert.equal(fresh(),true);
  } finally {bindLibrary(original);for(const [k,d] of g){if(d)Object.defineProperty(globalThis,k,d);else Reflect.deleteProperty(globalThis,k);}}
});
