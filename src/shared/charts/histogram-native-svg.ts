import { nativeVectorTextLines } from "./native-vector-text";
import { nativeAxisSummary, nativeDisplayFormat, nativeExactValue } from "./native-unit-display";
import { captureVectorAtoms, type VectorPrintPage } from "./native-vector-pagination";
import { escapeNativeSvgXml as esc, embeddedNativeSvgFontCss, type PublicationSvgFont } from "../publication-native-svg";
import { publicationFontLicense } from "../publication-font-license";
import { histogramCounts, histogramDensityCaption, histogramRectangles } from "./histogram";
import { type HistogramChartSpec } from "./chart-spec";

export interface NativeHistogramSvgStyle {
  paper: string; text: string; accent: string; grid: string;
  showTitle: boolean; showSubtitle: boolean; showSource: boolean;
}
const defaultStyle: NativeHistogramSvgStyle = {
  paper:"#ffffff",text:"#111318",accent:"#7c3aed",grid:"#c8cbd3",
  showTitle:true,showSubtitle:true,showSource:true,
};
function color(value: string) {
  if (!/^#[\da-f]{6}$/i.test(value)) throw new TypeError("原生矢量版颜色格式无效。");
  return value;
}
/** The unwrapped left and right labels share a baseline. Small exact numbers
 * can be hundreds of decimal places long. Measure the numeric alphabet in
 * the required, pinned Noto Sans SC Latin 400 face (2a75408e, 1000 units/em).
 * Preserve both original spellings unless their advances actually collide. */
function endpointLabels(values:readonly [number,number],measure:HistogramChartSpec["measure"],span:number,size:number) {
  const width=(s:string)=>{
    let units=0;
    for(let i=0;i<s.length;i++){
      const c=s[i];
      units+=c==="."||c===","?278:c==="%"?921:c==="-"?(s[i-1]==="e"?355:347):
        c==="e"?554:(c>="0"&&c<="9")||c==="+"||c==="$"?555:1000;
    }
    return units*size/1000;
  };
  const labels=values.map(n=>nativeExactValue(n,measure));
  if(width(labels[0])+width(labels[1])<=span)return labels;
  const format=nativeDisplayFormat(measure);
  // String(number) round-trips to the exact same IEEE value; no rounding,
  // percent conversion, unit inference or change to the full bin table.
  const compact=values.map(n=>format==="usd"?"$"+n:format==="percent"?n+"%":String(n));
  const savings=labels.map((s,i)=>width(s)-width(compact[i]));
  for(const i of savings[0]>=savings[1]?[0,1]:[1,0]){
    if(savings[i]>0)labels[i]=compact[i];
    if(width(labels[0])+width(labels[1])<=span-size)break;
  }
  return labels;
}
export function histogramNativeScene(spec: HistogramChartSpec, style = defaultStyle) {
  const paper=color(style.paper), ink=color(style.text), accent=color(style.accent), grid=color(style.grid);
  const counts=histogramCounts(spec.edges,spec.rows.map(row=>row.value));
  const { bins, below, above, missing, total }=counts;
  const shapes=histogramRectangles(spec.edges,spec.measure.reversed,bins);
  const fmt=(n:number)=>nativeExactValue(n,spec.measure);
  const unit=spec.measure.unit ? "（"+spec.measure.unit+"）" : "";
  const index=bins.map((_,i)=>i);if(spec.measure.reversed)index.reverse();
  const labels=bins.map(bin=>"["+fmt(bin.low)+", "+fmt(bin.high)+(bin.closedRight?"]":")"));
  const elements:string[]=[],visibleText:string[]=[];
  const print=captureVectorAtoms(elements);
  const text=(x:number,y:number,value:string,size=20,anchor:"start"|"end"="start")=>{
    visibleText.push(value);elements.push('<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+ink+'" text-anchor="'+anchor+'">'+esc(value)+"</text>");
  };
  const line=(x1:number,y1:number,x2:number,y2:number)=>elements.push('<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+grid+'" stroke-width="1"/>');
  let y=50;
  const paragraph=(value:string,size=20,cap=45)=>{for(const part of nativeVectorTextLines(value,cap)){text(42,y,part,size);y+=size+10;print.cut(y);}};
  paragraph("WILDBENCH · 原生矢量数据版",20);
  if(style.showTitle)paragraph(spec.title,32,30);
  if(style.showSubtitle&&spec.description)paragraph(spec.description,20);
  paragraph(nativeAxisSummary(spec.measure)+" · "+(spec.measure.better==="lower"?"越低越好":"越高越好")+" · "+(spec.measure.reversed?"横轴反向":"横轴正向"));
  paragraph(histogramDensityCaption(counts,shapes),18,51);
  print.cut(y,true);
  const plotY=y+10, factor=1.55;
  elements.push('<g transform="translate(42 '+plotY+') scale('+factor+')"><path d="M8 8 V178 H632" stroke="'+ink+'" fill="none"/>');
  shapes.forEach((g,i)=>elements.push('<rect x="'+g.x+'" y="'+g.y+'" width="'+g.width+'" height="'+g.height+'" fill="'+accent+'" stroke="'+ink+'" stroke-width="0.8"/>'));
  elements.push("</g>");
  y=plotY+190*factor+26;
  const left=42+8*factor,right=42+632*factor,first=spec.edges[0],last=spec.edges[spec.edges.length-1];
  const ends=endpointLabels(spec.measure.reversed?[last,first]:[first,last],spec.measure,right-left,18);
  text(left,y,ends[0],18);
  text(right,y,ends[1],18,"end");y+=40;print.cut(y,true);
  paragraph("全部 "+total+" · 箱内 "+(total-below-above-missing)+" · 小于首界 "+below+" · 大于末界 "+above+" · 缺测 "+missing);
  paragraph("分箱明细：左闭右开，最后一箱含右界",18);
  text(42,y,"数值区间"+unit);text(900,y,"频数（项）");
  y+=12;line(42,y,1098,y);y+=28;print.cut(y,true);
  for(const i of index){
    const lines=nativeVectorTextLines(labels[i],40);
    lines.forEach((v,k)=>text(42,y+k*27,v,19));
    text(900,y,String(bins[i].count),19);y+=lines.length*27+6;
    // Leave room for the next 19px glyph ascent, not just its baseline.
    line(42,y-20,1098,y-20);print.cut(y,true);
  }
  y+=20;
  if(style.showSource){paragraph("来源："+spec.source,18,51);if(spec.referenceUrl&&spec.referenceUrl!=="#")paragraph(spec.referenceUrl,16,58);}
  const height=Math.ceil(y+20);
  // No row ID, scripts, external resource URLs, image, or HTML foreignObject.
  return {width:1140,height,printIndex:print.finish(height,paper,ink),text:visibleText.join(" "),markup:'<rect width="1140" height="'+height+'" fill="'+paper+'"/>'+elements.join("")};
}
export function histogramNativeSvg(scene: VectorPrintPage, fonts: readonly PublicationSvgFont[]) {
  const css=embeddedNativeSvgFontCss(fonts);
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+scene.width+'" height="'+scene.height+'" viewBox="0 0 '+scene.width+' '+scene.height+'" font-family="WildBenchPublication, sans-serif">'+
    (css?"<metadata>"+esc(publicationFontLicense)+"</metadata><style>"+css+"</style>":"")+scene.markup+"</svg>";
}
