import assert from "node:assert/strict";
import { test } from "node:test";
import { awaitPngResource, pngCaptureSteps, verifiedPngBytes } from "../src/app/builder/chart-library/png-capture-step";

function deferred<T>(){
  let resolve!:(x:T)=>void,reject!:(e:unknown)=>void;
  const promise=new Promise<T>((ok,no)=>{resolve=ok;reject=no;});
  return {promise,resolve,reject};
}

test("PNG: deadline aborts a still-reading response body and observes a late local decoder without delivering",async()=>{
  const events:string[]=[], late=deferred<void>();
  let request!:Request, lateDeliveries=0;
  const step=pngCaptureSteps(undefined,1000);
  const stalled=step("图片与字体准备",20,async signal=>{
    // Request propagates the real AbortSignal. No external service or display is used.
    request=new Request("https://synthetic.invalid/font.woff2",{signal});
    const body=new Response(new ReadableStream<Uint8Array>({start(c){
      c.enqueue(new Uint8Array([119,79,70,50]));
      request.signal.addEventListener("abort",()=>{events.push("body aborted");c.error(request.signal.reason);},{once:true});
    }}));
    const local=awaitPngResource(signal,()=>late.promise,()=>events.push("released decoder"));
    await Promise.all([body.blob(),local]);lateDeliveries++;
  });
  await assert.rejects(stalled,/图片与字体准备超时.*重试/);
  assert.equal(request.signal.aborted,true);assert.deepEqual(events.sort(),["body aborted","released decoder"]);
  late.resolve();await Promise.resolve();assert.equal(lateDeliveries,0);
  assert.deepEqual(await pngCaptureSteps()("下一次编码",500,async()=>[0,1,255]),[0,1,255]);
});

test("PNG: one failed parallel asset stops every sibling; no late fetch is started",async()=>{
  const requests:string[]=[],dead=deferred<void>(), released=deferred<void>();
  await assert.rejects(pngCaptureSteps()("图片与字体准备",1000,async signal=>Promise.all([
    (async()=>{requests.push("A");throw new Error("bad font bytes");})(),
    (async()=>{requests.push("B");await awaitPngResource(signal,()=>dead.promise,()=>released.resolve());signal.throwIfAborted();requests.push("C");})()
  ])),/bad font bytes/);
  await released.promise;dead.resolve();await Promise.resolve();assert.deepEqual(requests,["A","B"]);
});

test("PNG: lifetime budget 0 refuses new work; a switched view cancels the current decode and refuses further stages",async()=>{
  const a=new AbortController();let started=0,cleared=0;
  const step=pngCaptureSteps(a.signal);
  await assert.rejects(pngCaptureSteps(undefined,0)("开始",250,async()=>{started++;}),/超时/);
  const transient=step("像素解码",1000,signal=>awaitPngResource(signal,()=>{started++;return new Promise<void>(()=>{});},()=>{cleared++;}));
  a.abort(new Error("另一件作品"));await assert.rejects(transient,/另一件作品/);
  await assert.rejects(step("下一阶段",1000,async()=>{started++;}),/另一件作品/);
  assert.deepEqual([started,cleared],[1,1]);
});

test("PNG: a stored gallery revision must match both sides of capture; a retired attempt cannot deliver verified bytes",async()=>{
  const a=new AbortController(), steps:string[]=[];
  const guard={signal:a.signal,before:async()=>{steps.push("before v2");}};
  const draw=async(s?:AbortSignal)=>{assert.equal(s,a.signal);steps.push("draw");return new Uint8Array([0,255]);};
  await assert.rejects(verifiedPngBytes(draw,async()=>{}, {...guard,before:async()=>{throw Error("source now v3");}}),/v3/);
  assert.equal(steps.length,0);
  await assert.rejects(verifiedPngBytes(draw,async()=>{steps.push("after v2");a.abort(Error("A→B→A"));},guard),/A→B→A/);
  assert.deepEqual(steps,["before v2","draw","after v2"]);
  const order:string[]=[], legacy=verifiedPngBytes(async()=>{order.push("capture synchronously");return 0;},async()=>{order.push("existing verifier");});
  assert.deepEqual(order,["capture synchronously"]);assert.equal(await legacy,0);
  assert.deepEqual(order,["capture synchronously","existing verifier"]);
});

test("PNG: a missing clipboard receipt never claims the write failed or retries delivery",async()=>{
  const receipt=deferred<boolean>();let calls=0;
  const result=pngCaptureSteps()("剪贴板回执",12,()=>{calls++;return receipt.promise;},"系统未返回剪贴板回执。请先粘贴核对。");
  await assert.rejects(result,/系统未返回剪贴板回执.*粘贴核对/);
  receipt.resolve(true);await Promise.resolve();assert.equal(calls,1);
});

test("PNG: switching while either connected version check is pending aborts its Request; no late draw or delivery",async()=>{
  for(const phase of ["before","after"] as const){
    const parent=new AbortController(),arrived=deferred<void>(); const events:string[]=[];
    let request!:Request;
    const gate=(signal:AbortSignal)=>{
      request=new Request("https://synthetic.invalid/directory",{signal});
      arrived.resolve();
      return awaitPngResource(request.signal,()=>new Promise<void>(()=>{}));
    };
    const op=verifiedPngBytes(async()=>{events.push("draw");return "png";},async signal=>{
      events.push("after");if(phase==="after")await gate(signal!);
    },{signal:parent.signal,before:async signal=>{events.push("before");if(phase==="before")await gate(signal);}});
    await arrived.promise;
    parent.abort(Error("当前作品已变化"));await assert.rejects(op,/当前作品已变化/);assert.equal(request.signal.aborted,true);
    assert.deepEqual(events,phase==="before"?["before"]:["before","draw","after"]);
  }
});
