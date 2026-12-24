import { test } from "node:test";
import assert from "node:assert/strict";
import { watchNaturalCanvasScroll } from "../src/app/builder/natural-canvas-scroll";

test("only a witnessed native scroll from the confirmed surface may persist its observed point", () => {
  type ScrollEvent = { type: string; isTrusted: boolean; target: Surface };
  class Surface {
    clientWidth=200;clientHeight=100;scrollWidth=900;scrollHeight=1000;scrollLeft=0;scrollTop=0;
    callbacks=new Map<string,Set<(e:ScrollEvent)=>void>>();
    addEventListener(n:string, f:(e:ScrollEvent)=>void){if(!this.callbacks.has(n))this.callbacks.set(n,new Set());this.callbacks.get(n)!.add(f);}
    removeEventListener(n:string, f:(e:ScrollEvent)=>void){this.callbacks.get(n)?.delete(f);}
    matches(){return false;} contains(t:unknown){return t===this;}
    fire(name:string,props:Record<string,unknown>={}){for(const f of this.callbacks.get(name)??[])f({isTrusted:true,type:name,target:this,...props});}
  }
  // This is a native-listener state-machine test, not browser trust or momentum E2E evidence.
  const descriptors=["window","Element"].map(s=>[s,Object.getOwnPropertyDescriptor(globalThis,s)] as const);
  const host=new Surface(), v=new Surface();
  Object.defineProperty(globalThis,"window",{configurable:true,value:host});
  Object.defineProperty(globalThis,"Element",{configurable:true,value:Surface});
  let active=true; const A:number[][]=[], B:number[][]=[];
  const setup=(out:number[][])=>watchNaturalCanvasScroll(v as unknown as HTMLElement,()=>active,(x,y)=>out.push([x,y]));
  const at=(x:number,y:number)=>{v.scrollLeft=x;v.scrollTop=y;v.fire("scroll");};
  const wheel=(x:number,y:number)=>v.fire("wheel",{deltaX:x,deltaY:y,deltaMode:0});
  const touch=(name:string,y?:number,second=false)=>v.fire(name,{touches:y===undefined?[]:[{identifier:3,clientX:2,clientY:y},...(second?[{identifier:4,clientX:4,clientY:8}]:[])]});
  let w=setup(A);
  try {
    at(0,19);host.fire("pagehide");assert.deepEqual(A,[]);
    v.fire("wheel",{deltaX:0,deltaY:60,deltaMode:0,isTrusted:false});at(0,33);host.fire("pagehide");assert.deepEqual(A,[]);
    wheel(0,60);at(0,63);at(0,93);v.scrollTop=370;host.fire("pagehide");
    assert.deepEqual(A,[[0,93]],"never snapshot unwitnessed DOM on cleanup");
    wheel(0,70);at(0,350);host.fire("pagehide");assert.equal(A.length,1);
    wheel(0,40);at(0,460);host.fire("pagehide");assert.equal(A.length,1);
    wheel(0,80);v.clientHeight=120;at(0,500);host.fire("pagehide");assert.equal(A.length,1);
    wheel(0,80);w.cancel();at(0,530);host.fire("pagehide");assert.equal(A.length,1);
    v.fire("keydown",{key:"ArrowDown",target:{}});at(0,570);host.fire("pagehide");assert.equal(A.length,1);
    v.fire("keydown",{key:"PageDown"});at(0,680);host.fire("pagehide");assert.deepEqual(A.at(-1),[0,680]);
    touch("touchstart",90);touch("touchmove",60);at(0,710);touch("touchmove",38);at(0,730);touch("touchend");
    at(0,826);host.fire("pagehide");assert.deepEqual(A.at(-1),[0,730],"no invented inertia outside displacement");
    touch("touchstart",90);touch("touchstart",80,true);touch("touchmove",30,true);at(0,855);host.fire("pagehide");assert.equal(A.length,3);
    wheel(20,0);at(13,855);w.dispose();assert.deepEqual(A.at(-1),[13,855]);
    w=setup(B);at(26,855);host.fire("pagehide");assert.deepEqual(B,[]);
    active=false;wheel(20,0);at(36,855);host.fire("pagehide");assert.deepEqual(B,[]);
  } finally {
    w.dispose();for(const [name,old] of descriptors){if(old)Object.defineProperty(globalThis,name,old);else Reflect.deleteProperty(globalThis,name);}
  }
});
