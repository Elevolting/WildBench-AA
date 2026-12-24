import test from "node:test";
import assert from "node:assert/strict";
import {nativeVectorAttempt,readyNativePrint} from "../src/app/builder/chart-library/native-vector-attempt";
import {publicationWoff2Bytes} from "../src/app/builder/studio/publication-svg-fonts";
test("M18 hung detached decoding releases its caller at deadline, never delivers",async()=>{
  const a=nativeVectorAttempt(undefined,15);let late!:()=>void,delivered=false;
  try{
    const step=a.wait(()=>new Promise<void>(resolve=>{late=resolve;})).then(()=>{delivered=true;});
    await assert.rejects(step,/超时/);late();await Promise.resolve();assert.equal(delivered,false);
  }finally{a.dispose();}
});
test("M18 closing or navigating an owned print tab while rAF is pending cannot enable print or verify",async()=>{
  for(const mode of ["close","navigate"]){
    const doc={} as Document;let frames=0,cleaned=0,verifies=0;
    const popup={document:doc,closed:false,requestAnimationFrame:()=>++frames,cancelAnimationFrame:()=>{cleaned++;}};
    const win=popup as unknown as Window,a=nativeVectorAttempt(win,1500);
    try{
      const job=readyNativePrint(win,doc,a,async()=>{verifies++;});assert.equal(frames,1);
      if(mode==="close")popup.closed=true;else popup.document={} as Document;
      await assert.rejects(job,/已关闭或已离开/);assert.deepEqual([verifies,cleaned,a.owns()],[0,1,false]);
    }finally{a.dispose();}
  }
});
test("M18 switched owner while font readiness is stalled cannot deliver to the previous tab",async()=>{
  let paint!:()=>void,font!:()=>void,verifies=0;
  const doc={fonts:{ready:new Promise<void>(r=>{font=r;})}} as unknown as Document;
  const win={document:doc,closed:false,requestAnimationFrame:(cb:()=>void)=>{paint=cb;return 1;}} as unknown as Window;
  const a=nativeVectorAttempt(win,1000);
  try{
    const job=readyNativePrint(win,doc,a,async()=>{verifies++;});paint();await Promise.resolve();
    a.abort();await assert.rejects(job,/已切换/);font();await Promise.resolve();assert.equal(verifies,0);
  }finally{a.dispose();}
});
test("M18 ready sheet rechecks head after fonts and never prints itself",async()=>{
  let prints=0,verifies=0;const doc={fonts:{ready:Promise.resolve()}} as unknown as Document;
  const win={document:doc,closed:false,print:()=>{prints++;},requestAnimationFrame:(f:()=>void)=>{f();return 7;}} as unknown as Window;
  const a=nativeVectorAttempt(win,1500);try{await readyNativePrint(win,doc,a,async()=>{verifies++;});assert.deepEqual([verifies,prints],[1,0]);}finally{a.dispose();}
});

test("a rejected font header releases the attempt-owned transport; disposal never owns another signal",async()=>{
  const a=nativeVectorAttempt(),other=new AbortController();
  let cancelled=0;const body=new ReadableStream<Uint8Array>({cancel(){cancelled++;}});
  const response=new Response(body,{headers:{"Content-Length":"300000"}});
  // Mimic fetch's existing subscription after headers: abort cancels the still-unread stream.
  a.signal.addEventListener("abort",()=>{void body.cancel();},{once:true});
  try{await assert.rejects(a.wait(()=>publicationWoff2Bytes(response,256*1024)),/超过大小限制/);}
  finally{a.dispose();}
  assert.equal(cancelled,1);assert.equal(a.signal.aborted,true);assert.equal(other.signal.aborted,false);
});
