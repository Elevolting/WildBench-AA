import {nativeCoordinatePaper,type NativeTickDomain} from "./native-coordinate-ticks";
import { nativeAxisSummary as label, nativeExactValue as exact, nativeQuantity } from "./native-unit-display";
import { bulletScale } from "./bullet";
import { bandPartialScaleNotice, bandProjection } from "./band-line";
import { bandXAxisLabel, bandXDisplay } from "./band-x-display";
import { bubbleProjection, bubbleZeroAreaNotice } from "./area-bubble";
import { type ChartMeasure, type AreaBubbleChartSpec, type BandLineChartSpec, type BulletChartSpec } from "./chart-spec";
import type { NativeHistogramSvgStyle } from "./histogram-native-svg";
import { observationSvgLayout, observationVectorDefaults, type ObservationSvgLayout } from "./native-observation-svg-layout";

export type NativeVectorObservationSpec=BulletChartSpec|AreaBubbleChartSpec|BandLineChartSpec;
const direction=(m:ChartMeasure)=>m.format==="date"?(m.better==="lower"?"较早优先":"较晚优先"):(m.better==="lower"?"越低越好":"越高越好");
const identity=(r:{name:string;provider:string},i:number)=>String(i+1)+". "+r.name+" · "+r.provider;

function bullet(s:BulletChartSpec,l:ObservationSvgLayout) {
  const m=s.measure,p=bulletScale(s.bands,s.rows,m.reversed);
  l.para(label(m)+" · "+direction(m)+" · "+(m.reversed?"横轴反向":"横轴正向"));
  l.para("实心条：实际值；实心点：有效零；刻线：各行自己的目标。缺测不绘。");
  l.para("左 → 右："+exact(m.reversed?p.high:p.low,m)+" → "+exact(m.reversed?p.low:p.high,m));
  l.para("背景区段（按原数值升序，不将区段自动解释为优劣）：",18);
  for(const band of s.bands)l.para(band.label+"："+exact(band.low,m)+" ～ "+exact(band.high,m),18);
  l.rule();l.stop();
  const at=(v:number)=>l.left+8+p.at(v)*(l.right-l.left-16);
  for(const [i,r] of s.rows.entries()){
    l.para(identity(r,i),21);l.para("实际 "+exact(r.actual,m)+" · 目标 "+exact(r.target,m),19);
    l.marks(top=>{
      const z=at(0),center=top+20,out:string[]=[];
      for(const [i,b] of s.bands.entries()){
        const a=at(b.low),h=at(b.high);
        out.push('<rect x="'+Math.min(a,h)+'" y="'+(top+6)+'" width="'+Math.abs(h-a)+'" height="28" fill="'+l.ink+'" opacity="'+(.10+.34*(i+1)/s.bands.length)+'"/>');
      }
      out.push('<path d="M'+z+' '+(top+2)+' V'+(top+37)+'" stroke="'+l.grid+'" stroke-dasharray="2 2"/>');
      if(r.actual!==null){
        const a=at(r.actual);
        out.push(r.actual===0?'<circle cx="'+z+'" cy="'+center+'" r="4.5" fill="'+l.accent+'"/>'
          :'<rect x="'+Math.min(z,a)+'" y="'+(center-5)+'" width="'+Math.abs(a-z)+'" height="10" fill="'+l.accent+'"/>');
      }
      if(r.target!==null){
        const t=at(r.target);
        out.push('<path d="M'+t+' '+(top+2)+' V'+(top+37)+' M'+(t-4)+' '+(top+2)+' h8" stroke="'+l.ink+'" stroke-width="2" fill="none"/>');
      }
      return out.join("");
    },42);
    l.rule();l.stop();
  }
}

function coordinateFigure(l:ObservationSvgLayout,d:NativeTickDomain,xAxis:ChartMeasure,yAxis:ChartMeasure,clear:number,
    draw:(x:(n:number)=>number,y:(n:number)=>number)=>string) {
  const p={left:l.left+35,right:l.right-35,top:32,bottom:342,font:18,clear};
  let plan=nativeCoordinatePaper(d,xAxis,yAxis,p);
  // Preserve the original data rectangle unless unusually long Y scale values
  // need a larger left gutter inside this fixed-width vector paper.
  if(plan.bounds.minX<5){p.left+=Math.ceil(5-plan.bounds.minX);plan=nativeCoordinatePaper(d,xAxis,yAxis,p);}
  l.marks(top=>{
    const x=(n:number)=>p.left+(p.right-p.left)*n,y=(n:number)=>top+342-310*n;
    const ticks=plan.ticks.map(t=>'<g data-coordinate-tick="'+t.dir+'" data-scale-value="'+t.value+'">'+
      '<line x1="'+t.ax+'" y1="'+(top+t.ay)+'" x2="'+t.x2+'" y2="'+(top+t.y2)+'" stroke="'+l.ink+'"/>'+
      t.lines.map((v,i)=>l.textMark(v,t.tx,top+t.ty+i*plan.line,plan.font,t.anchor)).join("")+'</g>').join("");
    return '<path d="M'+x(0)+' '+y(1)+' V'+y(0)+' H'+x(1)+'" stroke="'+l.ink+'" fill="none"/>'+draw(x,y)+ticks;
  },Math.max(374,Math.ceil(plan.bounds.maxY)+8));
  l.stop();
  for(const note of plan.notes)l.para(note,18);
}

function bubble(s:AreaBubbleChartSpec,l:ObservationSvgLayout) {
  const p=bubbleProjection(s.rows,s.x.reversed,s.y.reversed);
  l.para("X · "+label(s.x)+" · "+direction(s.x));
  l.para("Y · "+label(s.y)+" · "+direction(s.y));
  l.para("圆面积 · "+label(s.measure)+" · "+direction(s.measure));
  l.para("圆面积与原值成正比（不是半径），十字为有效零。缺坐标或面积的不绘点，同位置可重叠。",18);
  if(p.domain){
    const {minX,maxX,minY,maxY}=p.domain;
    l.para("X 左 → 右："+exact(s.x.reversed?maxX:minX,s.x)+" → "+exact(s.x.reversed?minX:maxX,s.x),18);
    l.para("Y 下 → 上："+exact(s.y.reversed?maxY:minY,s.y)+" → "+exact(s.y.reversed?minY:maxY,s.y),18);
    coordinateFigure(l,p.domain,s.x,s.y,30,(x,y)=>[...p.points].sort((a,b)=>b.radius-a.radius).map(({row,x:f,y:g,radius})=>{
      const cx=x(f),cy=y(g);
      return row.area===0?'<path d="M'+(cx-4)+' '+cy+' h8 M'+cx+' '+(cy-4)+' v8" fill="none" stroke="'+l.accent+'" stroke-width="2"/>':
        '<circle cx="'+cx+'" cy="'+cy+'" r="'+(radius*25)+'" fill="'+l.accent+'" fill-opacity=".5" stroke="'+l.accent+'" stroke-width=".75"/>';
    }).join(""));
  }else l.para("当前没有坐标与面积都齐全的观测。");
  const areaCaption=bubbleZeroAreaNotice(p) ?? (p.points.length
    ? "最大已绘面积量 "+(s.measure.format==="usd"||s.measure.format==="percent"?nativeQuantity(p.maxArea,s.measure):exact(p.maxArea,s.measure))
    : "无可比较的已绘面积量");
  l.para("全部 "+s.rows.length+" · 已绘 "+p.points.length+" · 缺项未绘 "+p.omitted+" · "+areaCaption+"。",18);
  l.rule();l.stop();l.para("原观测明细（录入顺序）");
  for(const [i,r] of s.rows.entries()){
    l.para(identity(r,i),20);
    l.para("X "+exact(r.x,s.x)+" · Y "+exact(r.y,s.y)+" · 面积 "+exact(r.area,s.measure),18);
    l.rule();l.stop();
  }
}

function band(s:BandLineChartSpec,l:ObservationSvgLayout){
  const p=bandProjection(s.rows,s.x.reversed,s.measure.reversed),partialNote=bandPartialScaleNotice(p);
  l.para("X · "+label(s.x,bandXAxisLabel(s.x))+" · "+direction(s.x));l.para("中值与区间 · "+label(s.measure)+" · "+direction(s.measure));
  l.para("缺中值断中线、缺一侧边界断区间带；「此前断开」将两者同时断开。图按 X 值连接，原观测顺序保留。",18);
  if(p.domain){
    const {minX,maxX,minY,maxY}=p.domain;
    const left=s.x.reversed?maxX:minX,right=s.x.reversed?minX:maxX;
    if(s.x.format==="date"){
      // Each endpoint is a complete text atom, not a concatenated ISO range
      // split at an arbitrary character during wrapping or PDF pagination.
      l.para("X 左端（UTC）："+bandXDisplay(left,s.x.format).text,18);
      l.para("X 右端（UTC）："+bandXDisplay(right,s.x.format).text,18);
    }else l.para("X 左 → 右："+exact(left,s.x)+" → "+exact(right,s.x),18);
    l.para("Y 下 → 上："+exact(s.measure.reversed?maxY:minY,s.measure)+" → "+exact(s.measure.reversed?minY:maxY,s.measure),18);
    coordinateFigure(l,p.domain,s.x,s.measure,11,(x,y)=>{
      const items:string[]=[];
      for(const seg of p.bands){
        if(seg.length===1){
          const v=seg[0],a=x(v.x),lo=y(v.low),hi=y(v.high);
          items.push('<path d="M'+a+' '+lo+' V'+hi+' M'+(a-3)+' '+lo+' H'+(a+3)+' M'+(a-3)+' '+hi+' H'+(a+3)+'" fill="none" stroke="'+l.accent+'" stroke-width="1.5"/>');
        }else{
          const pts=[...seg.map(v=>[x(v.x),y(v.high)]),...[...seg].reverse().map(v=>[x(v.x),y(v.low)])];
          items.push('<polygon points="'+pts.map(v=>v.join(",")).join(" ")+'" fill="'+l.accent+'" fill-opacity=".2" stroke="'+l.accent+'" stroke-width=".7"/>');
        }
      }
      for(const seg of p.lines) {
        if(seg.length>1) items.push('<polyline points="'+seg.map(v=>x(v.x)+","+y(v.y)).join(" ")+'" fill="none" stroke="'+l.accent+'" stroke-width="2"/>');
        for(const v of seg)items.push('<circle cx="'+x(v.x)+'" cy="'+y(v.y)+'" r="3" fill="'+l.accent+'"/>');
      }
      return items.join("");
    });
    if(partialNote)l.para(partialNote,18);
  }else l.para(partialNote || "没有可定位的纵值，中线和区间带不绘制。");
  l.para("全部 "+s.rows.length+" 条 · 中值连续段 "+p.lines.length+" · 区间连续段 "+p.bands.length+"。",18);
  const dates=s.x.format==="date";
  l.rule();l.stop();l.para(dates?"原观测明细（作者录入顺序；UTC 零点仅显示日期）":"原观测明细（作者录入顺序）");
  for(const [i,r] of s.rows.entries()){
    l.para(identity(r,i),20);
    const values="下界 "+exact(r.low,s.measure)+" · 中值 "+exact(r.value,s.measure)+" · 上界 "+exact(r.high,s.measure)+" · 此前断开："+(r.breakBefore?"是":"否");
    if(dates){
      l.para("X（UTC）："+bandXDisplay(r.x,s.x.format).text,18);
      l.para(values,18);
    }else l.para("X "+exact(r.x,s.x)+" · "+values,18);
    l.rule();l.stop();
  }
}

/** Vector/data rendition, deliberately not advertised as a screenshot of the
 * authored HTML layout. The shared font loader must see exactly visible text.
 * Do not serialize private observation IDs, work IDs or provenance fields. */
export function nativeObservationScene(spec:NativeVectorObservationSpec,style:NativeHistogramSvgStyle=observationVectorDefaults) {
  const l=observationSvgLayout(style);
  l.para("WILDBENCH · 原生矢量数据版",20);
  if(style.showTitle)l.para(spec.title,32);
  if(style.showSubtitle && spec.description)l.para(spec.description,19);
  l.stop();
  switch(spec.kind){
    case "bullet":bullet(spec,l);break;
    case "area-bubble":bubble(spec,l);break;
    case "band-line":band(spec,l);break;
  }
  if(style.showSource) { l.para("来源："+spec.source,18);
    if(spec.referenceUrl && spec.referenceUrl!=="#")l.para(spec.referenceUrl,16); }
  return l.scene();
}
