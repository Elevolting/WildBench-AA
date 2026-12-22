import { useRef, type PointerEvent, type RefObject } from "react";
import { matrixCanvasTapStayed, type MatrixPreviewProperties } from "./matrix-preview-context";
import styles from "./matrix-preview-properties.module.css";

/** The actual paper is deliberately separate from chart content and its viewing zoom. */
export function useMatrixCanvasSelection(properties:MatrixPreviewProperties|undefined) {
  const canvasSelector = useRef<HTMLButtonElement>(null);
  const canvasTap=useRef<{id:number;x:number;y:number}|null>(null);
  const pointer=(event:PointerEvent<HTMLElement>)=>({id:event.pointerId,x:event.clientX,y:event.clientY});
  const manipulating=(element:HTMLElement)=>Boolean(element.closest("[data-panning], [data-author-canvas-pinching]"));
  function startCanvasTap(event:PointerEvent<HTMLElement>){
    const root=event.currentTarget;
    // Only the actual paper surface, never whitespace within a plot/table or outside the paper.
    canvasTap.current=event.isPrimary&&event.button===0&&event.target===root&&
      !manipulating(root)&&root.ownerDocument.getSelection()?.type!=="Range"?pointer(event):null;
  }
  function keepCanvasTap(event:PointerEvent<HTMLElement>){
    if(canvasTap.current&&!matrixCanvasTapStayed(canvasTap.current,pointer(event)))canvasTap.current=null;
  }
  function finishCanvasTap(event:PointerEvent<HTMLElement>){
    const start=canvasTap.current, root=event.currentTarget, trigger=canvasSelector.current;
    canvasTap.current=null;
    if(!start||!trigger||event.target!==root||manipulating(root)||!matrixCanvasTapStayed(start,pointer(event))||
      root.ownerDocument.elementFromPoint(event.clientX,event.clientY)!==root||
      root.ownerDocument.getSelection()?.type==="Range")return;
    properties?.open({kind:"canvas"},trigger);
  }
  return { canvasSelector, surface:properties ? {
    "data-canvas-property-surface":"true",
    onPointerDown:startCanvasTap,
    onPointerMove:keepCanvasTap,
    onPointerUp:finishCanvasTap,
    onPointerCancel:()=>{canvasTap.current=null;},
    onPointerLeave:()=>{canvasTap.current=null;},
  } : undefined };
}

export function MatrixCanvasSelect({properties,buttonRef}:{
  properties?:MatrixPreviewProperties;
  buttonRef:RefObject<HTMLButtonElement|null>;
}) {
  if(!properties)return null;
  return <div className={styles.canvasTools} data-export-exclude="true">
    <button ref={buttonRef} type="button" className={styles.canvasSelect}
      aria-pressed={properties.selected?.kind==="canvas"}
      onClick={event=>properties.open({kind:"canvas"},event.currentTarget)}>选择画布属性</button>
  </div>;
}
