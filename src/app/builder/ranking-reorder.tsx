import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { useRef, useState, type PointerEvent } from "react";
import type { RankedModel } from "./model-ranking";
import styles from "./builder.module.css";

type MoveRow = (from: string, to: string) => void;

export function moveRankingRow<T>(rows: readonly T[], from: number, to: number): T[] | null {
  if (from < 0 || to < 0 || from >= rows.length || to >= rows.length || from === to) return null;
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

interface DragStart {
  row: string;
  pointer: number;
  x: number;
  y: number;
}

const rowSelector = "[data-ranking-row-id]";

function dropRow(event: PointerEvent<Element>): string | undefined {
  const zone = event.currentTarget.closest("[data-ranking-drag-zone]");
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement | SVGElement>(rowSelector);
  return zone && target && target.closest("[data-ranking-drag-zone]") === zone ? target.dataset.rankingRowId : undefined;
}

export function useRankingDrag(onMove: MoveRow | undefined) {
  const drag = useRef<DragStart | null>(null);
  const [over, setOver] = useState<string | null>(null);

  function clear() {
    drag.current = null;
    setOver(null);
  }

  function crossedThreshold(start: DragStart, event: PointerEvent<Element>): boolean {
    return Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 5;
  }

  return {
    rowProps: (row: string | undefined) => ({ "data-ranking-row-id": onMove ? row : undefined, "data-ranking-drop-target": Boolean(row && row === over) || undefined }),
    handleProps: (row: string | undefined) => !onMove || !row ? {} : ({
      "data-ranking-grip": true,
      onPointerDown(event: PointerEvent<Element>) {
        if (!event.isPrimary || event.button !== 0) return;
        drag.current = { row, pointer: event.pointerId, x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: PointerEvent<Element>) {
        const start = drag.current;
        if (start?.pointer !== event.pointerId || !crossedThreshold(start, event)) return;
        const target = dropRow(event);
        setOver(target && target !== start.row ? target : null);
      },
      onPointerUp(event: PointerEvent<Element>) {
        const start = drag.current;
        if (start?.pointer !== event.pointerId) return;
        const target = crossedThreshold(start, event) ? dropRow(event) : undefined;
        clear();
        if (target && target !== start.row) onMove(start.row, target);
      },
      onPointerCancel: clear,
      onLostPointerCapture: clear,
    }),
  };
}

export function RankingReorderList({ id, models, onMove }: { id: string; models: readonly RankedModel[]; onMove: MoveRow }) {
  const drag = useRankingDrag(onMove);
  return <ol id={id} className={styles.rankingReorderList} data-ranking-drag-zone data-export-exclude="true" aria-label="调整榜单显示顺序">
    {models.map((row, index) => {
      const rowId = row.rowId;
      if (!rowId) return null;
      const previous = models[index - 1]?.rowId;
      const next = models[index + 1]?.rowId;
      return <li key={rowId} {...drag.rowProps(rowId)}>
        <button type="button" className={styles.rankingReorderHandle} {...drag.handleProps(rowId)}
          aria-label={`拖动 ${row.name}，或按方向键移动`}
          onKeyDown={event => {
            const target = event.key === "ArrowUp" ? previous : event.key === "ArrowDown" ? next : undefined;
            if (!target) return;
            event.preventDefault();
            onMove(rowId, target);
          }}>
          <GripVertical size={16} aria-hidden="true" />
        </button>
        <span title={`${row.name} · ${row.provider}`}>{index + 1}. {row.name}</span>
        <button type="button" className={styles.rankingReorderHandle} aria-label={`上移 ${row.name}`} disabled={!previous}
          onClick={() => { if (previous) onMove(rowId, previous); }}><ArrowUp size={15} aria-hidden="true" /></button>
        <button type="button" className={styles.rankingReorderHandle} aria-label={`下移 ${row.name}`} disabled={!next}
          onClick={() => { if (next) onMove(rowId, next); }}><ArrowDown size={15} aria-hidden="true" /></button>
      </li>;
    })}
  </ol>;
}
