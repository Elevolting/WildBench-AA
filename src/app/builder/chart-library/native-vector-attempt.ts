import { awaitPngResource } from "./png-capture-step";

/** M18 only. Timers belong to the opener, not to a closed or background print tab.
 * Never close a window that was navigated elsewhere. A ready page is handed to the user. */
export function nativeVectorAttempt(popup?: Window, maximumMs=55_000) {
  const owner=popup?.document, c=new AbortController(), until=performance.now()+maximumMs;
  const closed=()=>new Error("打印页已关闭或已离开，未交付 PDF。");
  const timeout=()=>new Error("矢量版准备超时，未交付 SVG 或 PDF。请保持页面可见后重试。");
  function owns(){try{return !!popup&&!popup.closed&&popup.document===owner;}catch{return false;}}
  function check(){
    if(!c.signal.aborted){
      if(popup&&!owns())c.abort(closed());
      else if(performance.now()>=until)c.abort(timeout());
    }
    c.signal.throwIfAborted();
  }
  const deadline=setTimeout(()=>c.abort(timeout()),maximumMs);
  const watch=popup?setInterval(()=>{if(!owns())c.abort(closed());},150):undefined;
  async function wait<T>(start:()=>PromiseLike<T>,cancel?:()=>void){
    check();const x=await awaitPngResource(c.signal,start,cancel);check();return x;
  }
  return {check,wait,owns,signal:c.signal,abort:()=>c.abort(new Error("图表或工作库已切换，已取消矢量导出。")),
    dispose:()=>{
      clearTimeout(deadline);clearInterval(watch);
      // A rejected HTTP header can leave a response body unread. Stop this
      // attempt's transports as well; do not close or change a ready print page.
      if(!c.signal.aborted)c.abort();
    }};
}
export type NativeVectorAttempt=ReturnType<typeof nativeVectorAttempt>;
export async function readyNativePrint(popup:Window,doc:Document,attempt:NativeVectorAttempt,verify:()=>Promise<void>){
  let handle:number|undefined;
  await attempt.wait(()=>new Promise<void>(resolve=>{handle=popup.requestAnimationFrame(()=>resolve());}),
    ()=>{try{if(handle!==undefined)popup.cancelAnimationFrame(handle);}catch{/* already closed */}});
  await attempt.wait(()=>doc.fonts.ready);
  await attempt.wait(verify);attempt.check();
}
