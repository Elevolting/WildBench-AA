import type { ChartPaperSettings } from "../chart-library/chart-paper";

export const localBatchFontName={aa:"AA 榜单",editorial:"编辑衬线",sans:"现代无衬线"} as const;
export function sameBatchWindow(p:ChartPaperSettings,win:Window) {
  return p.width===win.innerWidth && p.height===win.innerHeight && p.dpr===win.devicePixelRatio;
}
export class BatchWindowChanged extends Error {
  constructor(p:ChartPaperSettings){super("窗口布局已变化，本次不导出受影响的项目；此前成功的图片仍可下载。恢复固定时的窗口（"+p.width+" × "+p.height+"，像素比 "+p.dpr+"）后可重试，或清空并重新固定。");}
}

/** A resize during one run invalidates it even if the original viewport is
 * quickly restored. A later explicit retry may reuse that original size. */
export function watchBatchWindow(p:ChartPaperSettings,win:Window,controller:AbortController) {
  const stop=()=>{if(!controller.signal.aborted)controller.abort(new BatchWindowChanged(p));};
  const check=()=>{if(!sameBatchWindow(p,win))stop();return !controller.signal.aborted;};
  if(!check())return {check,release(){}};
  const dpi=win.matchMedia("(resolution: "+p.dpr+"dppx)");
  win.addEventListener("resize",stop);
  dpi.addEventListener("change",stop);
  win.document.addEventListener("visibilitychange",check);
  win.addEventListener("pageshow",check);
  function release(){
    win.removeEventListener("resize",stop);dpi.removeEventListener("change",stop);
    win.document.removeEventListener("visibilitychange",check);win.removeEventListener("pageshow",check);
    controller.signal.removeEventListener("abort",release);
  }
  controller.signal.addEventListener("abort",release,{once:true});check();
  return {check,release};
}
