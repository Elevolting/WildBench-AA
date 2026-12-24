import { useLayoutEffect, useRef, useState } from "react";
import { quarterLabelsFit, type QuarterAxes } from "../../../shared/charts/quarter-metric-axes";
import { chartTheme } from "../chart-theme";

type Surface=SVGSVGElement;
const selectors=[".recharts-xAxis .recharts-cartesian-axis-tick-value",".recharts-yAxis .recharts-cartesian-axis-tick-value",".recharts-yAxis .recharts-label"] as const;
const fontKeys=["font-family","font-size","font-weight","font-style","font-stretch","letter-spacing","word-spacing"] as const;
const font=(n:Element)=>{const s=getComputedStyle(n);return fontKeys.map(k=>s.getPropertyValue(k)).join("|")};
const overlap=(a:DOMRect,b:DOMRect)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.75 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.75;

/** Only the actual Recharts SVG can confirm visible full axes. Sorted physical
 * coordinates also catch a reversed-Y or a missing-quarter slot drawn wrongly. */
export function actualQuarterAxes(svg:Surface,p:QuarterAxes):boolean {
  const x=Array.from(svg.querySelectorAll<SVGTextElement>(selectors[0])),y=Array.from(svg.querySelectorAll<SVGTextElement>(selectors[1])),
    c=svg.querySelectorAll<SVGTextElement>(selectors[2]),box=svg.getBoundingClientRect();
  if(!svg.isConnected || x.length!==p.x.length || y.length!==p.y.length || c.length!==1 || c[0].textContent!==p.caption)return false;
  if(x.some((n,i)=>n.textContent!==p.x[i]))return false;
  const yByText=new Map(y.map(n=>[n.textContent,n]));if(!p.yt.every(t=>yByText.has(t)))return false;
  const xr=x.map(n=>n.getBoundingClientRect()),yr=p.yt.map(t=>yByText.get(t)!.getBoundingClientRect()),all=[...xr,...yr,c[0].getBoundingClientRect()];
  if(all.some((b,i)=>![b.left,b.top,b.right,b.bottom].every(Number.isFinite)||b.width<=0||b.height<=0||
    b.left<box.left-.75||b.right>box.right+.75||b.top<box.top-.75||b.bottom>box.bottom+.75||
    all.slice(i+1).some(other=>overlap(b,other))))return false;
  const fullGrid=(v:number[])=>{const step=(v[v.length-1]-v[0])/(v.length-1);
    return step>0 && v.every((x,i)=>Math.abs(x-(v[0]+i*step))<=Math.max(1.25,step*.0125));};
  return fullGrid(xr.map(b=>(b.left+b.right)/2)) && fullGrid(yr.map(b=>(b.top+b.bottom)/2*(p.reversed?1:-1)));
}

/** Measuring SVG has no plot/data, IDs, interactive children, or layout box.
 * The producer removes it from capture; it never asks Recharts' global cache. */
export function QuarterAxisProbe({plan}:{plan:QuarterAxes}){
 return <svg data-export-exclude="true" aria-hidden="true" focusable="false" width="0" height="0"
   style={{position:"absolute",visibility:"hidden",pointerEvents:"none",overflow:"hidden"}}>
  {plan.x.map(t=><text key={t} data-q-probe="x" fontSize={chartTheme.tick.fontSize} className="recharts-text recharts-cartesian-axis-tick-value">{t}</text>)}
  {plan.yt.map(t=><text key={t} data-q-probe="y" fontSize={chartTheme.tick.fontSize} className="recharts-text recharts-cartesian-axis-tick-value">{t}</text>)}
  <text data-q-probe="c" fontSize={12} className="recharts-text recharts-label">{plan.caption}</text>
 </svg>;
}

const captureChecks=new WeakMap<HTMLElement,()=>boolean>();
export function hasSettledQuarterInk(card:HTMLElement):boolean {
  const plots=card.querySelectorAll<HTMLElement>('[data-quarter-axis]');
  return !plots.length || plots.length===1 && captureChecks.get(plots[0])?.()===true;
}

export function useQuarterAxes(plan:QuarterAxes|undefined){
 const plot=useRef<HTMLDivElement>(null),[enabled,setEnabled]=useState<string>(),key=plan?.key;
 useLayoutEffect(()=>{
  const box=plot.current;if(!box||!plan)return;
  const doc=box.ownerDocument,fonts=doc.fonts;
  let alive=true,raf=0,rejected="",lastMismatch="",count=0;
  const probes=(k:string)=>Array.from(box.querySelectorAll<SVGTextElement>('[data-q-probe="'+k+'"]'));
  function inspect(){
    const svg=box!.querySelector<Surface>(':scope > .recharts-responsive-container svg.recharts-surface');
    if(!box!.isConnected||!svg||!svg.isConnected||fonts.status!=="loaded")return;
    const {width,height}=svg.viewBox.baseVal,w=box!.clientWidth,h=box!.clientHeight;
    if(width<=0||height<=0||Math.abs(w-width)>1||Math.abs(h-height)>1)return;
    const groups=[probes("x"),probes("y"),probes("c")],real=selectors.map(sel=>svg.querySelector(sel));
    if(groups.some(g=>!g.length)||real.some(n=>!n))return;
    try {
    const sizes=groups.map(g=>g.map(n=>{const b=n.getBBox();return {width:b.width,height:b.height}})),
      same=groups.every((g,i)=>font(g[0])===font(real[i]!)),
      signature=JSON.stringify([key,w,h,sizes,real.map(n=>font(n!))]);
    return {svg,signature,fit:same&&quarterLabelsFit(plan!,width,height,sizes[0],sizes[1],sizes[2][0])};
    } catch { return {svg,signature:"unmeasurable",fit:false}; }
  }
  function canCapture(){
    const g=inspect();if(!g)return false;
    return box!.dataset.quarterAxis==="full" ? g.fit && actualQuarterAxes(g.svg,plan!) :
      g.svg.querySelector(selectors[2])?.textContent===plan!.caption && (!g.fit || rejected===g.signature);
  }
  const tick=()=>{
    raf=0;if(!alive)return;
    const g=inspect();
    if(!g){delete box!.dataset.quarterVerified;setEnabled(undefined);return;}
    if(!g.fit||rejected===g.signature){delete box!.dataset.quarterVerified;setEnabled(undefined);return;}
    if(box!.dataset.quarterAxis==="full"){
      if(actualQuarterAxes(g.svg,plan!)){box!.dataset.quarterVerified="true";lastMismatch="";count=0;return;}
      delete box!.dataset.quarterVerified;
      if(lastMismatch!==g.signature){lastMismatch=g.signature;count=0;}
      // A single React/ResponsiveContainer transition is not a settled failure.
      if(++count>=2){rejected=g.signature;setEnabled(undefined);return;}
    }else {setEnabled(key);return;} // The actual React mode mutation schedules its own post-render check.
    schedule();
  };
  const schedule=()=>{if(alive&&!raf)raf=requestAnimationFrame(tick)};
  const watch=new ResizeObserver(schedule);watch.observe(box);for(const n of box.querySelectorAll('[data-q-probe]'))watch.observe(n);
  const render=new MutationObserver(schedule);render.observe(box,{childList:true,subtree:true,attributes:true,attributeFilter:["viewBox","data-quarter-axis"]});
  captureChecks.set(box,canCapture);fonts.addEventListener("loading",schedule);fonts.addEventListener("loadingdone",schedule);
  fonts.addEventListener("loadingerror",schedule);doc.addEventListener("visibilitychange",schedule);schedule();
  return()=>{alive=false;cancelAnimationFrame(raf);watch.disconnect();render.disconnect();captureChecks.delete(box);
    fonts.removeEventListener("loading",schedule);fonts.removeEventListener("loadingdone",schedule);fonts.removeEventListener("loadingerror",schedule);
    doc.removeEventListener("visibilitychange",schedule);delete box.dataset.quarterVerified;};
 },[key,plan]);
 return {plot,full:!!key&&enabled===key};
}
