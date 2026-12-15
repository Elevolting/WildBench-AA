import { createContext, useContext, useMemo, useState } from "react";
import type { ChartSpec } from "./chart-spec";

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
