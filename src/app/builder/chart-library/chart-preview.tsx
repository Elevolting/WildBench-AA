import { createContext, useContext, useMemo, useRef, useState, type PointerEvent } from "react";
import { rankColumnWidthRange, type FigureFrame } from "../../../shared/figure-frame";
import gripStyles from "../figure-frame-editor.module.css";
import type { ChartSpec } from "../../../shared/charts/chart-spec";

type Choices = {
  fingerprint: number;
  first: number;
  second: number;
  mode: "lines" | "table";
  order: number;
  highlight: string | null;
  groupAxis: "model" | "benchmark";
  groupColor: "brand" | "benchmark";
  measureHighlight: string | null;
  modelHighlight: string | null;
  categoryHighlight: string | null;
  range: { dates: string; start: number; end: number } | null;
};
export type ChartChoiceValues = Partial<Choices>;
export type ChartChoiceScope = { mismatch: boolean; values: ChartChoiceValues; change: (patch: ChartChoiceValues) => void };

export const ChartChoices = createContext<ChartChoiceScope | null>(null);
export const StylePreview = createContext(false);
export const FrameTableFitPreview = createContext(false);
/** Author-only reading aid. The composed/exported card never sees this scope. */
export const FrameTableFreezePreview = createContext(false);
export type FrameTableResize = {
  enabled: (key: string) => boolean;
  width: (key: string, value: number) => void;
  fit: (key: string) => void;
};
export const FrameTableResizePreview = createContext<FrameTableResize | null>(null);

export function FigureColumnGrip({ column, label, width }: { column: string | undefined; label: string; width: number }) {
  const renderer = useContext(FrameTableResizePreview);
  const draft = useRef<{ id: number; x: number; base: number; sign: number } | null>(null);
  const lastDrag = useRef(0);
  const taps = useRef({ time: 0, count: 0 });
  const [cursor, setCursor] = useState<{ width: number; shift: number } | null>(null);
  if (!column || !renderer?.enabled(column)) return null;
  const [low, high] = rankColumnWidthRange;
  const bounded = (value: number) => Math.min(high, Math.max(low, Math.round(value)));
  const measuredWidth = (target: HTMLElement) => bounded(target.closest("th")?.getBoundingClientRect().width ?? width);
  function stop(element: HTMLElement, id: number) {
    draft.current = null;
    setCursor(null);
    if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
  }
  function valueAt(event: PointerEvent<HTMLButtonElement>, active: NonNullable<typeof draft.current>) {
    return bounded(active.base + active.sign * (event.clientX - active.x));
  }
  return <button type="button" role="separator" aria-orientation="vertical" data-export-exclude="true"
    aria-label={label + "列宽边缘"} aria-valuemin={low} aria-valuemax={high} aria-valuenow={cursor?.width ?? bounded(width)}
    aria-valuetext={(cursor?.width ?? bounded(width)) + " 像素"} className={gripStyles.columnWidthGrip}
    style={cursor ? { transform: "translateX(" + cursor.shift + "px)" } : undefined} data-dragging={cursor ? "true" : undefined}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0 || draft.current) return;
      const element = event.currentTarget;
      const start = measuredWidth(element);
      draft.current = { id: event.pointerId, x: event.clientX, base: start,
        sign: getComputedStyle(element).direction === "rtl" ? -1 : 1 };
      event.preventDefault(); event.stopPropagation();
      element.focus({ preventScroll: true });
      element.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      const active = draft.current;
      if (!active || active.id !== event.pointerId) return;
      const next = valueAt(event, active);
      setCursor({ width: next, shift: active.sign * (next - active.base) });
    }}
    onPointerUp={event => {
      const active = draft.current;
      if (!active || active.id !== event.pointerId) return;
      const next = valueAt(event, active);
      const moved = Math.abs(event.clientX - active.x) >= 4;
      stop(event.currentTarget, event.pointerId);
      const now = Date.now();
      if (moved) {
        lastDrag.current = now;
        taps.current = { time: 0, count: 0 };
        renderer.width(column, next);
      } else {
        taps.current = { time: now, count: now - taps.current.time <= 400 ? taps.current.count + 1 : 1 };
      }
    }}
    onPointerCancel={event => { if (draft.current?.id === event.pointerId) stop(event.currentTarget, event.pointerId); }}
    onLostPointerCapture={event => { if (draft.current?.id === event.pointerId) { draft.current = null; setCursor(null); } }}
    onDoubleClick={event => {
      event.preventDefault(); event.stopPropagation();
      // Compatibility clicks produced by a drag aren't two deliberate taps.
      if (taps.current.count >= 2 || Date.now() - lastDrag.current > 400) {
        taps.current = { time: 0, count: 0 };
        renderer.fit(column);
      }
    }}
    onKeyDown={event => {
      const active = draft.current;
      if (event.key === "Escape" && active) { event.preventDefault(); event.stopPropagation(); stop(event.currentTarget, active.id); return; }
      const steps = event.shiftKey ? 24 : 8;
      const start = measuredWidth(event.currentTarget);
      const dir = getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1;
      const next = event.key === "Home" ? low : event.key === "End" ? high :
        event.key === "ArrowLeft" ? start - steps * dir : event.key === "ArrowRight" ? start + steps * dir : undefined;
      if (next === undefined) return;
      event.preventDefault(); event.stopPropagation();
      renderer.width(column, bounded(next));
    }}>
    <span aria-hidden="true" className={gripStyles.columnWidthMark} />
    {cursor && <span aria-hidden="true" className={gripStyles.columnWidthBadge}>{cursor.width} px</span>}
  </button>;
}

export const FrameTable = createContext<Pick<FigureFrame, "table" | "tableType" | "tableDecoration" | "rowEmphasis" | "rankColumns" | "rankOrder" | "rankTint"> | undefined>(undefined);
export const FrameLegend = createContext<FigureFrame["legend"]>("auto");

export function useLegendPosition(fallback: "top" | "bottom" | "hidden" = "top") {
  const value = useContext(FrameLegend);
  return value === "auto" ? fallback : value;
}

export function useStylePreview() { return useContext(StylePreview); }

/** View-only choices are not work fields. The style dialog mirrors them, but
 * cannot change them or cause a save. Never reuse row indices on a new roster. */
export function useChartChoices({ id, libraryId, previewOrigin, spec }: {
  id: string; libraryId?: string; previewOrigin?: string; spec: ChartSpec;
}) {
  const identity = useMemo(() => {
    // Indices refer only to this ordered set. XY highlights use actual series
    // keys; the transient date window also needs the same date domain.
    if ("points" in spec && spec.kind !== "quarter") {
      const dates = (spec.kind === "line" || spec.kind === "step") && spec.x.format === "date";
      const groups = [...new Set(spec.points.map(p => JSON.stringify([p.provider, p.series])))].sort();
      return JSON.stringify([spec.kind, groups, dates && [...new Set(spec.points.map(p => p.x))].sort()]);
    }
    if (spec.kind === "category" || spec.kind === "group" || spec.kind === "stack" || spec.kind === "share" || spec.kind === "radar") {
      // Highlights are label/identity keyed, not positions. Preserve a pure
      // reorder, but never silently fall back to All after a roster change.
      const rows = spec.selection ? spec.selection.map(index => spec.rows[index]) : spec.rows;
      const members = rows.map(row => JSON.stringify([row.name, row.provider, row.group,
        spec.kind === "category" && row.values[0] === null])).sort();
      return JSON.stringify([spec.kind, members, spec.measures.map(metric => metric.label).sort()]);
    }
    const roster = spec.kind === "trait-elo" || spec.kind === "fingerprint"
      ? spec.rows.map(row => [row.name, row.provider, row.group]) :
      spec.kind === "matrix" ? spec.measures.map(metric => metric.label) : null;
    return JSON.stringify([spec.kind, roster]);
  }, [spec]);
  const [state, setState] = useState({
    id, libraryId, identity, values: {} as Partial<Choices>, mismatch: false,
  });
  if (state.id !== id || state.libraryId !== libraryId || state.identity !== identity) {
    const related = libraryId === state.libraryId && (state.id === id || state.id === previewOrigin);
    const matches = related && state.identity === identity;
    setState({
      id, libraryId, identity, values: matches ? state.values : {},
      mismatch: related && (state.mismatch || (!matches && Object.values(state.values).some(value => value !== null))),
    });
  }
  function change(patch: Partial<Choices>) {
    setState(prev => prev.id === id && prev.libraryId === libraryId && prev.identity === identity ?
      { ...prev, mismatch: false, values: { ...prev.values, ...patch } } : prev);
  }
  return { values: state.values, mismatch: state.mismatch, change };
}

export function ChartChoiceNotice({ className, disabled }: { className: string; disabled: boolean }) {
  const scope = useContext(ChartChoices);
  return <p className={className} data-export-exclude="true" role={scope?.mismatch ? "alert" : undefined}>
    {scope?.mismatch ? <>
      名单或指标已改变，原选择未沿用。请重新选择后再导出图片，或
      <button type="button" id="library-accept-view" disabled={disabled} onClick={() => scope.change({})}>确认使用当前视图</button>
    </> : "视图选择仅本页有效。PNG 使用当前视图，重开作品使用默认视图。"}
  </p>;
}

export function useChartChoice<Key extends keyof Choices>(name: Key, initial: Choices[Key]) {
  const scope = useContext(ChartChoices);
  const [local, setLocal] = useState(initial);
  const sample = useStylePreview();
  function update(value: Choices[Key]) {
    if (sample) return;
    if (scope) scope.change({ [name]: value });
    else setLocal(value);
  }
  return [scope?.values[name] ?? local, update] as const;
}

/** null marks a read-only tight proof; undefined keeps legacy controls in place. */
export const TightPaperControls = createContext<HTMLElement | null | undefined>(undefined);
