import { useId } from "react";
import type { AuthorAnnotation } from "../../../shared/charts/author-annotations";

type Scale = { scale?: (value: number) => number };
type Geometry = {
  offset?: {left: number; top: number; width: number; height: number};
  xAxisMap?: Record<string, Scale>;
  yAxisMap?: Record<string, Scale>;
};

export function ChartAnnotationOverlay({geometry, annotations, avoid}: {
  geometry: Geometry; annotations: readonly AuthorAnnotation[];
  avoid: readonly {x: number; y: number}[];
}) {
  const id = useId();
  const { offset, xAxisMap, yAxisMap } = geometry;
  const sx = xAxisMap?.["0"]?.scale, sy = yAxisMap?.["0"]?.scale;
  if (!offset || !sx || !sy || !annotations.length) return null;
  const {left, top, width, height} = offset;
  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null;
  const right = left + width, bottom = top + height;
  const clip = id + "-annotation-clip";
  const arrow = id + "-annotation-arrow";
  const inside = (x: number, y: number) => x >= left && x <= right && y >= top && y <= bottom;
  const occupied = avoid.map(point => ({ x: sx(point.x), y: sy(point.y) }));
  const used: {x: number; y: number}[] = [];
  const label = (number: number, anchorX: number, anchorY: number) => {
    if (!inside(anchorX, anchorY)) return null;
    const span = number >= 10 ? 10 : 8;
    const attempts = [[14,-13],[-14,-13],[14,13],[-14,13],[24,0],[-24,0],[0,-27],[0,27],[29,-19],[-29,-19]];
    const candidate = attempts.map(([dx,dy]) => ({
      x: Math.max(left+span,Math.min(right-span,anchorX+dx)),
      y: Math.max(top+8,Math.min(bottom-8,anchorY+dy)),
    })).find(pt => !used.some(other => Math.abs(other.x-pt.x)<23 && Math.abs(other.y-pt.y)<18) &&
      !occupied.some(point => Math.abs(point.x-pt.x)<span+5 && Math.abs(point.y-pt.y)<12));
    if (!candidate) return null;
    used.push(candidate);
    return <g data-annotation-number={number}>
      <line x1={anchorX} y1={anchorY} x2={candidate.x} y2={candidate.y} stroke="var(--ink-secondary)" strokeWidth={0.85} />
      <rect x={candidate.x-span} y={candidate.y-7} width={span*2} height={14} rx={5} fill="#ffffff" stroke="#475569" strokeWidth={.85} />
      <text x={candidate.x} y={candidate.y+3.4} fill="#111827" textAnchor="middle" fontWeight={700} fontSize={11}>{number}</text>
    </g>;
  };
  return <g pointerEvents="none" aria-hidden="true" data-author-annotations="">
    <defs>
      <clipPath id={clip}><rect x={left} y={top} width={width} height={height} /></clipPath>
      <marker id={arrow} viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
        <path d="M0 0 L8 4 L0 8 Z" fill="var(--ink-secondary)" />
      </marker>
    </defs>
    <g clipPath={`url(#${clip})`}>
      {annotations.map((annotation,index) => {
        const { id: key, kind } = annotation;
        const number = index + 1;
        if (kind === "rule") {
          const horizontal = annotation.axis === "y";
          const at = (horizontal ? sy : sx)(annotation.at);
          if (!Number.isFinite(at)) return null;
          return <g key={key} data-annotation-id={key}>
            <line x1={horizontal ? left : at} y1={horizontal ? at : top}
              x2={horizontal ? right : at} y2={horizontal ? at : bottom}
              stroke="var(--ink-secondary)" strokeDasharray="5 4" strokeWidth={1.5} />
            {label(number, horizontal ? left + 5 : at, horizontal ? at : top + 5)}
          </g>;
        }
        if (kind === "note") {
          const x = sx(annotation.anchor.x), y = sy(annotation.anchor.y);
          if (!inside(x, y)) return null;
          return <g key={key} data-annotation-id={key}>{label(number, x, y)}</g>;
        }
        const first = kind === "region" ? annotation.lower : annotation.from;
        const last = kind === "region" ? annotation.upper : annotation.to;
        const x1 = sx(first.x), x2 = sx(last.x), y1 = sy(first.y), y2 = sy(last.y);
        if (![x1,x2,y1,y2].every(Number.isFinite)) return null;
        if (kind === "arrow") return <g key={key} data-annotation-id={key}>
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--ink-secondary)" strokeWidth={1.7} markerEnd={`url(#${arrow})`} />
          {label(number, x1, y1)}
        </g>;
        const x = Math.min(x1,x2), y = Math.min(y1,y2);
        return <g key={key} data-annotation-id={key}>
          <rect x={x} y={y} width={Math.abs(x2-x1)} height={Math.abs(y2-y1)}
            fill="var(--ink-secondary)" fillOpacity={.12} stroke="var(--ink-secondary)" strokeOpacity={.5} />
          {label(number, Math.max(left,x), Math.max(top,y))}
        </g>;
      })}
    </g>
  </g>;
}
