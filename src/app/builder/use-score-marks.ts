import { useRef, type PointerEvent, type KeyboardEvent, type MouseEvent } from "react";
import { participantNameFor } from "../../shared/participant-display";
import type { ColumnModel, ScoreChartProps } from "./score-chart-data";
import { useRankingDrag } from "./ranking-reorder";

export function useScoreMarks({ onMoveModel, onActivateModel, sample, models }: ScoreChartProps) {
  const drag = useRankingDrag(onMoveModel);
  const press = useRef<{ pointer: number; id: string; x: number; y: number; moved: boolean } | null>(null);
  function markMotion(event: PointerEvent<Element>) {
    const start = press.current;
    if (start?.pointer === event.pointerId &&
      (Math.hypot(start.x - event.clientX, start.y - event.clientY) >= 5 ||
       event.currentTarget.closest("[data-author-canvas-pinching], [data-panning]"))) start.moved = true;
  }
  const markName = onActivateModel && !sample ? participantNameFor(models) : undefined;
  function markProps(model: ColumnModel, painted: string, value: string) {
    const grip = drag.handleProps(model.rowId);
    const id = model.galleryTargetKey ?? model.rowId;
    if (!onActivateModel || !markName || !id) return grip;
    return {
      ...grip,
      role: "button" as const,
      tabIndex: 0,
      "aria-label": model.galleryEditLabel ?? `编辑柱子：${markName(model)} · ${value}`,
      "aria-haspopup": "dialog" as const,
      "data-studio-column-edit": model.galleryEditLabel ? undefined : id,
      "data-gallery-column-edit": model.galleryEditLabel ? id : undefined,
      onPointerDown(event: PointerEvent<Element>) {
        if (event.isPrimary && event.button === 0) {
          press.current = { pointer: event.pointerId, id, x: event.clientX, y: event.clientY, moved: false };
        } else if (press.current) press.current.moved = true;
        grip.onPointerDown?.(event);
      },
      onPointerMove(event: PointerEvent<Element>) {
        markMotion(event);
        grip.onPointerMove?.(event);
      },
      onPointerUp(event: PointerEvent<Element>) {
        markMotion(event);
        grip.onPointerUp?.(event);
      },
      onPointerCancel(event: PointerEvent<Element>) {
        if (press.current?.pointer === event.pointerId) press.current.moved = true;
        grip.onPointerCancel?.(event);
      },
      onClick(event: MouseEvent<Element>) {
        const start = press.current;
        press.current = null;
        // Native assistive activation has detail 0; physical clicks require
        // the same mark and no move, even if the pointer dragged and returned.
        if (event.detail !== 0 && (start?.id !== id || start.moved)) return;
        onActivateModel(id, event.currentTarget, painted);
      },
      onKeyDown(event: KeyboardEvent<Element>) {
        if ((event.key !== "Enter" && event.key !== " ") || event.repeat ||
          event.nativeEvent.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        onActivateModel(id, event.currentTarget, painted);
      },
    };
  }
  return { drag, markProps };
}
