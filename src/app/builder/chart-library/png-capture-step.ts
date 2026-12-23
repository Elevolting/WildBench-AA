/** Bound one capture, not the document's font set or another user's render.
 * Network stages must pass this signal to fetch (including response-body reads).
 * Browser-only decoding can finish privately; callbacks never deliver after abort. */
export function awaitPngResource<T>(signal:AbortSignal,start:()=>PromiseLike<T>,cancel?:()=>void):Promise<T>{
  signal.throwIfAborted();
  return new Promise<T>((resolve,reject)=>{
    let live=true;
    function finish(action:()=>void){
      if(!live)return;live=false;signal.removeEventListener("abort",aborted);action();
    }
    function aborted(){
      finish(()=>{try{cancel?.();}catch{/* Keep the original cancellation reason. */}reject(signal.reason);});
    }
    signal.addEventListener("abort",aborted,{once:true});
    try{Promise.resolve(start()).then(value=>finish(()=>resolve(value)),error=>finish(()=>reject(error)));}
    catch(error){finish(()=>reject(error));}
  });
}

export function pngCaptureSteps(parent?:AbortSignal,totalMs=240_000){
  const end=performance.now()+totalMs;
  return async function step<T>(label:string,maximumMs:number,run:(signal:AbortSignal)=>PromiseLike<T>,timeoutReason?:string|Error):Promise<T>{
    parent?.throwIfAborted();
    const controller=new AbortController(),signal=controller.signal;
    const remaining=Math.min(maximumMs,end-performance.now());
    // A delivery whose bytes have already been handed off can supply its own
    // identity-bearing reason: no OS acknowledgment is not evidence of failure.
    const timeout=()=>typeof timeoutReason==="object" ? timeoutReason : new Error(timeoutReason??("PNG "+label+"超时。没有交付这张图，请保持页面可见、核对连接后重试。"));
    if(!(remaining>0))throw timeout();
    const until=performance.now()+remaining, parentAbort=()=>controller.abort(parent?.reason);
    parent?.addEventListener("abort",parentAbort,{once:true});
    const timer=setTimeout(()=>controller.abort(timeout()),Math.ceil(remaining));
    try {
      const result=await awaitPngResource(signal,()=>run(signal));
      // A long synchronous browser operation can delay its own timeout callback.
      if(performance.now()>=until)throw timeout();
      return result;
    } finally {
      clearTimeout(timer);parent?.removeEventListener("abort",parentAbort);
      // If one parallel asset failed, stop all its sibling fetches/readers before returning.
      if(!signal.aborted)controller.abort();
    }
  };
}

export type PngCaptureGuard={signal:AbortSignal;before?:(signal:AbortSignal)=>Promise<void>};
/** Existing publication/ranking projections may be pinned another way. Only a
 * connected gallery caller opts into checking its saved head before capture. */
export async function verifiedPngBytes<T>(draw:(signal?:AbortSignal)=>Promise<T>,verify?:(signal?:AbortSignal)=>Promise<void>,guard?:PngCaptureGuard){
  guard?.signal.throwIfAborted();
  if(guard?.before){
    const before=guard.before;
    await pngCaptureSteps(guard.signal)("成图前版本核对",8_000,before);
    guard.signal.throwIfAborted();
  }
  const bytes=await draw(guard?.signal);
  guard?.signal.throwIfAborted();
  if(verify) {
    // Connected gallery verification passes the same abort into the real GET.
    // Preserve older pinned callers' own validation when no attempt is supplied.
    if(guard)await pngCaptureSteps(guard.signal)("交付前版本核对",8_000,signal=>verify(signal));
    else await verify();
  }
  guard?.signal.throwIfAborted();
  return bytes;
}
