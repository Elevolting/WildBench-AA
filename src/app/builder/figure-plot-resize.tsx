import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { figureAspectInkRange, figureAspectPlotHeightRange } from "../../shared/figure-frame";
import styles from "./figure-frame-editor.module.css";

export type PlotSize = { width?: number; height?: number };
type Drag = { id: number; x: number; y: number; width: number; height: number; original: PlotSize; moved: boolean };

export function FigurePlotResize({ preview, value, disabled, change }: {
  preview: RefObject<HTMLDivElement | null>; value: PlotSize; disabled: boolean; change: (size: PlotSize) => void;
}) {
  const drag = useRef<Drag | null>(null);
  const [notice, setNotice] = useState("");
  const [edge, setEdge] = useState<HTMLElement>();
  // The canvas is an overflow viewport. Anchor inside the actual plot so
  // scrolling to the lower-right corner moves the handle with the artwork.
  useLayoutEffect(() => {
    const root = preview.current;
    if (!root || disabled) return;
    let last: HTMLElement | null | undefined;
    function locate() {
      const next = root?.querySelector<HTMLElement>("[data-frame-aspect-plot]");
      if (next === last) return;
      last = next;
      setEdge(next ?? undefined);
    }
    locate();
    const observer = new MutationObserver(() => {
      if (!last || !root.contains(last)) locate();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [disabled, preview]);


  function size() {
    const card = preview.current?.querySelector<HTMLElement>("[data-figure-frame]");
    const ink = card?.querySelector<HTMLElement>("[data-frame-ink]");
    const plot = card?.querySelector<HTMLElement>("[data-frame-aspect-plot]");
    const svg = plot?.querySelector("svg.recharts-surface");
    if (!card || !svg) return undefined;
    const css = getComputedStyle(card);
    const naturalWidth = card.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    const width = ink?.clientWidth || Math.max(naturalWidth, plot?.clientWidth ?? 0);
    const height = Math.round(svg.getBoundingClientRect().height);
    if (!Number.isFinite(width) || width <= 0 || height <= 0) return undefined;
    return { width, height };
  }

  function resize(width: number, height: number) {
    const next = {
      width: Math.round(Math.max(600, Math.min(figureAspectInkRange[1], width))),
      height: Math.round(Math.max(figureAspectPlotHeightRange[0], Math.min(1200, height))),
    };
    setNotice(`绘图区 ${next.width} × ${next.height} px（草稿）`);
    change(next);
  }

  const gesture = (onCanvas: boolean) => <button type="button"
      aria-label={onCanvas ? "拖动图内绘图区右下边缘" : "拖动绘图区右下边缘"}
      className={styles.plotResizeHandle + (onCanvas ? " " + styles.plotResizeEdge : "")}
      data-export-exclude="true" disabled={disabled}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0 || drag.current) return;
        const current = size();
        if (!current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, ...current, original: value, moved: false };
      }}
      onPointerMove={e => {
        const start = drag.current;
        if (!start || start.id !== e.pointerId) return;
        const x = e.clientX - start.x, y = e.clientY - start.y;
        if (!start.moved && Math.hypot(x,y) < 5) return;
        start.moved = true;
        resize(start.width + x, start.height + y);
      }}
      onPointerUp={e => { if (drag.current?.id === e.pointerId) drag.current = null; }}
      onPointerCancel={e => {
        const start = drag.current;
        if (!start || start.id !== e.pointerId) return;
        drag.current = null;
        if (start.moved) change(start.original);
        setNotice("已取消此次拖动。");
      }}
      onLostPointerCapture={e => {
        const start = drag.current;
        if (!start || start.id !== e.pointerId) return;
        drag.current = null;
        if (start.moved) change(start.original);
        setNotice("已取消此次拖动。");
      }}
      onKeyDown={e => {
        if (e.key === "Escape" && drag.current) {
          e.preventDefault(); e.stopPropagation();
          const start = drag.current;
          drag.current = null;
          if (start.moved) change(start.original);
          if (e.currentTarget.hasPointerCapture(start.id)) e.currentTarget.releasePointerCapture(start.id);
          setNotice("已取消此次拖动。");
          return;
        }
        if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || drag.current) return;
        const steps: Record<string, [number, number] | undefined> = { ArrowUp: [0, -16], ArrowDown: [0, 16], ArrowLeft: [-16, 0], ArrowRight: [16, 0] };
        const step = steps[e.key];
        const current = step && size();
        if (!step || !current) return;
        e.preventDefault(); e.stopPropagation();
        resize(current.width + step[0], current.height + step[1]);
      }}><span aria-hidden="true">↘</span></button>;

  return <div className={styles.plotResize} data-export-exclude="true">
    {gesture(false)}
    {!disabled && edge?.isConnected && createPortal(gesture(true), edge)}
    <span role="status">{notice || "拖图内右下角或这里的手柄，也可按方向键。确认应用才保存。"}</span>
  </div>;
}
