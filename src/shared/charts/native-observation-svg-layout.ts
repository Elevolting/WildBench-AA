import { nativeVectorTextLines } from "./native-vector-text";
import { captureVectorAtoms } from "./native-vector-pagination";
import { escapeNativeSvgXml } from "../publication-native-svg";
import type { NativeHistogramSvgStyle } from "./histogram-native-svg";

export const observationVectorDefaults: NativeHistogramSvgStyle = {
  paper:"#ffffff",text:"#111318",accent:"#7c3aed",grid:"#c8cbd3",
  showTitle:true,showSubtitle:true,showSource:true,
};
const safePaint = (value:string) => {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new TypeError("原生矢量版颜色须为六位 RGB。");
  return value;
};

export function observationSvgLayout(style:NativeHistogramSvgStyle) {
  const paper=safePaint(style.paper), ink=safePaint(style.text), accent=safePaint(style.accent), grid=safePaint(style.grid);
  const width=1140, left=48, right=1092, elements:string[]=[], strings:string[]=[], safeBreaks:number[]=[];
  const print=captureVectorAtoms(elements);
  let y=28;
  function next(amount:number) { y+=amount; }
  function stop() { print.cut(y,true);const at=Math.floor(y);if(at>0 && safeBreaks[safeBreaks.length-1]!==at)safeBreaks.push(at); }
  function para(content:string,size=20) {
    // Keep labels, including long Unicode names and units, out of reserved
    // numeric columns by using a full-width running layout. Never abbreviate.
    // Count code points (not UTF-16 halves); use a generous 1.3-em estimate.
    const cap=Math.max(1,Math.floor((right-left)/(size*1.3)));
    for(const chunk of nativeVectorTextLines(content,cap)){
      y+=size;
      strings.push(chunk);
      elements.push('<text x="'+left+'" y="'+y+'" font-size="'+size+'" xml:space="preserve" fill="'+ink+'">'+escapeNativeSvgXml(chunk)+'</text>');
      y+=Math.ceil(size*.42);print.cut(y);
    }
  }
  function rule() { y+=5; elements.push('<path d="M'+left+' '+y+' H'+right+'" stroke="'+grid+'" fill="none"/>');y+=7; }
  /** Add visible generated axis text to the font corpus and the SAME plot
   * fragment. It creates neither a paragraph nor a separate pagination cut. */
  function textMark(raw:string,x:number,baseline:number,size:number,anchor:"start"|"middle"|"end") {
    if(typeof raw!=="string"||![x,baseline,size].every(Number.isFinite)||size<=0||
      !["start","middle","end"].includes(anchor))throw new TypeError("矢量刻度几何无效。");
    strings.push(raw);
    return '<text x="'+x+'" y="'+baseline+'" text-anchor="'+anchor+'" font-size="'+size+'" fill="'+ink+'">'+escapeNativeSvgXml(raw)+'</text>';
  }
  // Marks are generated numeric geometry and escaped textMark output only.
  function marks(draw:(top:number)=>string,height:number) { elements.push(draw(y));y+=height;print.cut(y); }
  function scene(){
    const height=Math.ceil(y+24);
    return {width,height,text:strings.join(" "),markup:'<rect width="'+width+'" height="'+height+'" fill="'+paper+'"/>'+elements.join(""),
      printIndex:print.finish(height,paper,ink),safeBreaks:[...safeBreaks,height]};
  }
  return {para,rule,next,stop,marks,textMark,scene,ink,accent,grid,left,right};
}
export type ObservationSvgLayout=ReturnType<typeof observationSvgLayout>;
