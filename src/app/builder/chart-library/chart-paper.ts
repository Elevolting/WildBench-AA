/** The portal dialog and its offscreen capture do not necessarily inherit the
 * workspace's typography. This is transient rendering state, never work data. */
export type ChartPaperSettings = Readonly<{
  heading:string; body:string; family:string; baseHeading:string; baseBody:string; smooth:string;
  preset:"aa"|"editorial"|"sans"; width:number; height:number; dpr:number;
}>;

export function captureChartPaperSettings(scopes: readonly HTMLElement[], win: Window): ChartPaperSettings {
  if(scopes.length!==1 || !scopes[0].isConnected || scopes[0].ownerDocument!==win.document) {
    throw new Error("无法核实当前工作区的纸面字体，未固定图表纸面。");
  }
  const style=win.getComputedStyle(scopes[0]), value=(name:string)=>style.getPropertyValue(name).trim();
  const heading=value("--heading-face"),body=value("--body-face"),family=style.fontFamily;
  const baseHeading=value("--font-victor-serif"),baseBody=value("--font-suisse-intl");
  if(!heading||!body||!baseHeading||!baseBody||!family)throw new Error("工作区纸面字体尚未就绪，未固定图表纸面。");
  const font=win.document.documentElement.dataset.chartFont;
  if(font && font!=="aa" && font!=="editorial" && font!=="sans")throw new Error("无法核实图表基础字体。");
  const width=win.innerWidth,height=win.innerHeight,dpr=win.devicePixelRatio;
  if(!(width>0&&height>0&&dpr>0&&[width,height,dpr].every(Number.isFinite)))throw new Error("无法核实当前窗口尺寸，未固定图表纸面。");
  return Object.freeze({heading,body,family,baseHeading,baseBody,smooth:value("-webkit-font-smoothing"),preset:font==="editorial"?"editorial":font==="sans"?"sans":"aa",width,height,dpr});
}

/** Apply only to the temporary parent. The work's own chart font declarations
 * on its descendant paper remain authoritative. Never add the workspace's layout class. */
export function applyChartPaperSettings(host:HTMLElement,p:ChartPaperSettings) {
  for(const [k,v] of [["--heading-face",p.heading],["--body-face",p.body],
    ["--font-victor-serif",p.baseHeading],["--font-suisse-intl",p.baseBody],["font-family",p.family],
    ["-webkit-font-smoothing",p.smooth]])if(v)host.style.setProperty(k,v);
}
