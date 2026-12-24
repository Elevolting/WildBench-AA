import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { participantBrief, participantNameFor } from "../../shared/participant-display";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent } from "react";
import type { RankedModel } from "./model-ranking";
import scoreStyles from "./score-chart.module.css";
import motion from "./motion.module.css";

type MoveRow = (from: string, to: string) => void;

export function moveRankingRow<T>(rows: readonly T[], from: number, to: number): T[] | null {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= rows.length || to >= rows.length || from === to) return null;
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

type DragAxis = "x" | "y";

interface DragStart {
  row: string;
  pointer: number;
  handle: Element;
  x: number;
  y: number;
  zone: HTMLElement;
  axis: DragAxis;
  originalCenter: number;
}

interface DraggingRow {
  row: string;
  dx: number;
  dy: number;
}

const rowSelector = "[data-ranking-row-id]";
const zoneSelector = "[data-ranking-drag-zone]";

function rowBounds(zone: HTMLElement, axis: DragAxis) {
  const bounds = new Map<string, { start: number; end: number; column: boolean }>();
  for (const element of zone.querySelectorAll<HTMLElement | SVGElement>(rowSelector)) {
    const row = element.dataset.rankingRowId;
    if (!row || element.closest(zoneSelector) !== zone) continue;
    // A column slot is centered on its bar, while its angled axis label is not.
    const slot = element.querySelector("[data-ranking-column-hit-area]");
    const previous = bounds.get(row);
    if (previous?.column && !slot) continue;
    const rect = (slot ?? element).getBoundingClientRect();
    const start = axis === "x" ? rect.left : rect.top;
    const end = axis === "x" ? rect.right : rect.bottom;
    if (slot || !previous) bounds.set(row, { start, end, column: Boolean(slot) });
    else bounds.set(row, { start: Math.min(start, previous.start), end: Math.max(end, previous.end), column: false });
  }
  return bounds;
}

function zoneOrigin(zone: HTMLElement, axis: DragAxis, rect: DOMRect): number {
  return axis === "x" ? rect.left - zone.scrollLeft : rect.top - zone.scrollTop;
}

function dropRow(start: DragStart, event: PointerEvent<Element>): string | null {
  const { zone, axis } = start;
  const rect = zone.getBoundingClientRect();
  const { clientX, clientY } = event;
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;

  const coordinate = axis === "x" ? clientX : clientY;
  const originalCenter = start.originalCenter + zoneOrigin(zone, axis, rect);
  let closest = start.row;
  let distance = Math.abs(coordinate - originalCenter);
  for (const [row, bounds] of rowBounds(zone, axis)) {
    if (row === start.row) continue;
    const nextDistance = Math.abs(coordinate - (bounds.start + bounds.end) / 2);
    if (nextDistance < distance) {
      closest = row;
      distance = nextDistance;
    }
  }
  return closest === start.row ? null : closest;
}

export function useRankingDrag(onMove: MoveRow | undefined) {
  const drag = useRef<DragStart | null>(null);
  const [dragging, setDragging] = useState<DraggingRow | null>(null);
  const [over, setOver] = useState<string | null>(null);

  return useMemo(() => {
    function clearDragState() {
      drag.current = null;
      setDragging(null);
      setOver(null);
    }

    function clear(event: PointerEvent<Element>) {
      if (drag.current?.pointer === event.pointerId) clearDragState();
    }

    function ownedByCanvasPinch(start: DragStart, event: PointerEvent<Element>): boolean {
      return event.pointerType === "touch" && start.zone.closest("[data-author-canvas-pinching]") !== null;
    }

    function crossedThreshold(start: DragStart, event: PointerEvent<Element>): boolean {
      return Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 5;
    }

    return {
      rowProps: (row: string | undefined) => {
        const active = onMove && dragging && row === dragging.row ? dragging : null;
        const style = active ? { "--ranking-drag-x": `${active.dx}px`, "--ranking-drag-y": `${active.dy}px` } as CSSProperties : undefined;
        return {
          "data-ranking-row-id": onMove ? row : undefined,
          "data-ranking-dragging": active ? true : undefined,
          "data-ranking-drop-target": Boolean(onMove && row && row === over) || undefined,
          style,
        };
      },
      handleProps: (row: string | undefined) => !onMove || !row ? {} : ({
        "data-ranking-grip": true,
        onPointerDown(event: PointerEvent<Element>) {
          if (!event.isPrimary || event.button !== 0) return;
          // A finger on chart ink pans the framed sheet. Reordering by
          // touch is reserved for the explicit controls outside the artwork.
          if (event.pointerType === "touch" && !(event.currentTarget instanceof HTMLButtonElement) &&
            event.currentTarget.closest("[data-author-canvas-viewport]")) return;
          const previous = drag.current;
          if (previous?.handle.isConnected && previous.handle.hasPointerCapture(previous.pointer)) return;
          const zone = event.currentTarget.closest<HTMLElement>(zoneSelector);
          if (!zone) return;
          const axis = zone.dataset.rankingDragAxis === "x" ? "x" : "y";
          const bounds = rowBounds(zone, axis).get(row);
          if (!bounds) return;
          const originalCenter = (bounds.start + bounds.end) / 2 - zoneOrigin(zone, axis, zone.getBoundingClientRect());
          if (previous) clearDragState();
          drag.current = { row, pointer: event.pointerId, handle: event.currentTarget, x: event.clientX, y: event.clientY, zone, axis, originalCenter };
          if (!(event.currentTarget instanceof HTMLButtonElement)) event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
        },
        onPointerMove(event: PointerEvent<Element>) {
          const start = drag.current;
          if (start?.pointer !== event.pointerId) return;
          if (ownedByCanvasPinch(start, event)) { clear(event); return; }
          if (!dragging && !crossedThreshold(start, event)) return;
          setDragging({
            row: start.row,
            dx: start.axis === "x" ? event.clientX - start.x : 0,
            dy: start.axis === "y" ? event.clientY - start.y : 0,
          });
          setOver(dropRow(start, event));
        },
        onPointerUp(event: PointerEvent<Element>) {
          const start = drag.current;
          if (start?.pointer !== event.pointerId) return;
          const target = !ownedByCanvasPinch(start, event) && (dragging || crossedThreshold(start, event)) ? dropRow(start, event) : null;
          clear(event);
          if (target) onMove(start.row, target);
        },
        onDragStart: (event: DragEvent<Element>) => event.preventDefault(),
        onPointerCancel: clear,
        onLostPointerCapture: clear,
      }),
    };
  }, [dragging, onMove, over]);
}

export function RankingReorderList({ id, models, onMove }: { id: string; models: readonly RankedModel[]; onMove: MoveRow }) {
  const drag = useRankingDrag(onMove);
  const list = useRef<HTMLOListElement>(null);
  const pending = useRef<{ row: string; trigger: HTMLButtonElement } | null>(null);
  const [moved, setMoved] = useState("");
  const label = participantNameFor(models);
  const position = models.findIndex(model => model.rowId === moved);
  useLayoutEffect(() => {
    const target = pending.current;
    if (!target) return;
    pending.current = null;
    const { trigger, row } = target;
    if (document.activeElement !== document.body && document.activeElement !== trigger) return;
    const item = list.current?.querySelector<HTMLElement>(`[data-ranking-row-id="${CSS.escape(row)}"]`);
    const button = trigger.isConnected && !trigger.disabled ? trigger : item?.querySelector<HTMLButtonElement>("[data-ranking-grip]");
    if (!button || !item?.contains(button)) return;
    button.focus({ preventScroll: true });
    item.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [models]);
  function move(trigger: HTMLButtonElement, row: string, target: string) {
    pending.current = { row, trigger };
    setMoved(row);
    onMove(row, target);
  }
  return <><ol ref={list} id={id} className={`${scoreStyles.rankingReorderList} ${motion.detailReveal}`} data-ranking-drag-zone data-ranking-drag-axis="y" data-export-exclude="true" aria-label="调整榜单显示顺序">
    {models.map((row, index) => {
      const rowId = row.rowId;
      if (!rowId) return null;
      const identity = label(row);
      const visible = row.participant ? row.name + " · " + participantBrief(row) : row.name;
      const previous = models[index - 1]?.rowId;
      const next = models[index + 1]?.rowId;
      return <li key={rowId} {...drag.rowProps(rowId)}>
        <button type="button" className={scoreStyles.rankingReorderHandle} {...drag.handleProps(rowId)}
          aria-label={`拖动 ${identity}，或按方向键移动`} aria-keyshortcuts="ArrowUp ArrowDown"
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey ||
              event.metaKey || event.shiftKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
            event.preventDefault();
            const target = event.key === "ArrowUp" ? previous : next;
            if (target && !event.repeat) move(event.currentTarget, rowId, target);
          }}>
          <GripVertical size={16} aria-hidden="true" />
        </button>
        <span title={`${identity} · ${row.provider}`}>{index + 1}. {visible}</span>
        <button type="button" className={scoreStyles.rankingReorderHandle} aria-label={`上移 ${identity}`} disabled={!previous}
          onClick={event => { if (previous && event.detail < 2) move(event.currentTarget, rowId, previous); }}><ArrowUp size={15} aria-hidden="true" /></button>
        <button type="button" className={scoreStyles.rankingReorderHandle} aria-label={`下移 ${identity}`} disabled={!next}
          onClick={event => { if (next && event.detail < 2) move(event.currentTarget, rowId, next); }}><ArrowDown size={15} aria-hidden="true" /></button>
      </li>;
    })}
  </ol><span className="sr-only" role="status" data-export-exclude="true">
    {position >= 0 && `${label(models[position])} · 第 ${position + 1} 行，共 ${models.length} 行`}
  </span></>;
}
