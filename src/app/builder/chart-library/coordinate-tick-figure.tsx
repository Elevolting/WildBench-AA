import type {ReactNode} from "react";
import {nativeCoordinatePaper,type NativeTickDomain} from "../../../shared/charts/native-coordinate-ticks";
import type {ChartMeasure} from "../../../shared/charts/chart-spec";

const paper={
  bubble:{left:28,right:472,top:26,bottom:225,clear:28,font:23,height:250},
  band:{left:12,right:488,top:12,bottom:225,clear:10,font:23,height:240},
} as const;
export function coordinateX(kind:keyof typeof paper,f:number){const p=paper[kind];return p.left+(p.right-p.left)*f;}
export function coordinateY(kind:keyof typeof paper,f:number){const p=paper[kind];return p.bottom-(p.bottom-p.top)*f;}
/** Only the full author plot gets scale ink. Thumbnails keep their original
 * viewBox and marks. Expand genuine gutters rather than moving data points. */
export function CoordinateTickFigure({kind,domain,xAxis,yAxis,title,label,className,children}:{
  kind:keyof typeof paper;domain:NativeTickDomain;xAxis:ChartMeasure;yAxis:ChartMeasure;title:string;label:string;className:string;children:ReactNode;
}) {
  const p=paper[kind],plan=nativeCoordinatePaper(domain,xAxis,yAxis,p),b=plan.bounds;
  const left=Math.min(0,Math.floor(b.minX)-5),top=Math.min(0,Math.floor(b.minY)-4);
  const right=Math.max(500,Math.ceil(b.maxX)+5),bottom=Math.max(p.height,Math.ceil(b.maxY)+5);
  return <>
    <svg role="img" aria-label={label} className={className} viewBox={[left,top,right-left,bottom-top].join(" ")}>
      <title>{title}</title><path d={`M${p.left} ${p.top} V${p.bottom} H${p.right}`} fill="none" stroke="currentColor"/>
      {children}
      <g fill="currentColor" fontSize={plan.font}>
        {plan.ticks.map(t=><g key={t.dir+":"+t.value} data-coordinate-tick={t.dir} data-scale-value={t.value}>
          <line x1={t.ax} y1={t.ay} x2={t.x2} y2={t.y2} stroke="currentColor"/>
          {t.lines.map((v,i)=><text key={i} x={t.tx} y={t.ty+i*plan.line} textAnchor={t.anchor}>{v}</text>)}
        </g>)}
      </g>
    </svg>
    {plan.notes.map(note=><p key={note}>{note}</p>)}
  </>;
}
