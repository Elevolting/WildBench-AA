/** The portal dialog and its offscreen capture do not necessarily inherit the
 * Studio main's typography. This is transient rendering state, never work data. */
export type LocalBatchPaper = Readonly<{
  heading:string; body:string; family:string; baseHeading:string; baseBody:string; smooth:string;
  preset:"aa"|"editorial"|"sans"; width:number; height:number; dpr:number;
}>;

export function captureLocalBatchPaper(scopes: readonly HTMLElement[], win: Window): LocalBatchPaper {
  if(scopes.length!==1 || !scopes[0].isConnected || scopes[0].ownerDocument!==win.document) {
    throw new Error("无法核实当前工作区的纸面字体，未固定本批。");
  }
  const style=win.getComputedStyle(scopes[0]), value=(name:string)=>style.getPropertyValue(name).trim();
  const heading=value("--heading-face"),body=value("--body-face"),family=style.fontFamily;
  const baseHeading=value("--font-victor-serif"),baseBody=value("--font-suisse-intl");
  if(!heading||!body||!baseHeading||!baseBody||!family)throw new Error("工作区纸面字体尚未就绪，未固定本批。");
  const font=win.document.documentElement.dataset.chartFont;
  if(font && font!=="aa" && font!=="editorial" && font!=="sans")throw new Error("无法核实本批基础字体。");
  const width=win.innerWidth,height=win.innerHeight,dpr=win.devicePixelRatio;
  if(!(width>0&&height>0&&dpr>0&&[width,height,dpr].every(Number.isFinite)))throw new Error("无法核实当前窗口尺寸，未固定本批。");
  return Object.freeze({heading,body,family,baseHeading,baseBody,smooth:value("-webkit-font-smoothing"),preset:font==="editorial"?"editorial":font==="sans"?"sans":"aa",width,height,dpr});
}

/** Apply only to the temporary parent. The work's own chart font declarations
 * on its descendant paper remain authoritative. Never add the workspace's layout class. */
export function applyLocalBatchPaper(host:HTMLElement,p:LocalBatchPaper) {
  for(const [k,v] of [["--heading-face",p.heading],["--body-face",p.body],
    ["--font-victor-serif",p.baseHeading],["--font-suisse-intl",p.baseBody],["font-family",p.family],
    ["-webkit-font-smoothing",p.smooth]])if(v)host.style.setProperty(k,v);
}

export const localBatchFontName={aa:"AA 榜单",editorial:"编辑衬线",sans:"现代无衬线"} as const;
export function sameBatchWindow(p:LocalBatchPaper,win:Window) {
  return p.width===win.innerWidth && p.height===win.innerHeight && p.dpr===win.devicePixelRatio;
}
export class BatchWindowChanged extends Error {
  constructor(p:LocalBatchPaper){super("窗口布局已变化，本次不导出受影响的项目；此前成功的图片仍可下载。恢复固定时的窗口（"+p.width+" × "+p.height+"，像素比 "+p.dpr+"）后可重试，或清空并重新固定。");}
}

/** A resize during one run invalidates it even if the original viewport is
 * quickly restored. A later explicit retry may reuse that original size. */
export function watchBatchWindow(p:LocalBatchPaper,win:Window,controller:AbortController) {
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
