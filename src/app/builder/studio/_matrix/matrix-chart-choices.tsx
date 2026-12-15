import { useContext, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { ChartChoices, type ChartChoiceValues } from "../../chart-library/chart-preview";
import { FigureStyleEditor } from "../../figure-style-editor";
import type { MatrixVisuals } from "./studio-matrix-visuals";

// Axis and legend choices are transient, not matrix edits. Share them with
// the read-only style preview (including its portal) rather than giving the
// second plot a fresh set of defaults. Never inherit another work's choices.
export function MatrixChartChoices({ children, visuals, library, work, session }: {
  children: ReactNode;
  visuals: MatrixVisuals;
  library?: string;
  work: string | null;
  session: number;
}) {
  const mode = visuals.presentation.viewMode;
  const view = JSON.stringify([library, work, session, mode]);
  const roster = useMemo(() => {
    if (mode !== "group" && mode !== "stacked" && mode !== "radar") return "";
    const { draft, publication: { visibleIndices } } = visuals;
    const rows = visibleIndices.map(index => {
      const row = draft.spec.rows[index];
      return JSON.stringify([draft.rowIds?.[index] ?? index, row.name, row.provider, row.group]);
    }).sort();
    const measures = draft.spec.measures.map((measure, index) =>
      JSON.stringify([draft.columnIds?.[index] ?? index, measure.label])).sort();
    return JSON.stringify([rows, measures, mode === "radar" ? draft.appearance.radarRows : null]);
  }, [mode, visuals]);
  const [state, setState] = useState({ view, roster, values: {} as ChartChoiceValues });
  if (state.view !== view || state.roster !== roster) {
    // Keep the axis orientation on roster changes, never a stale highlight.
    const { groupAxis, groupColor } = state.values;
    setState({ view, roster, values: state.view === view ? { groupAxis, groupColor } : {} });
  }
  const scope = useMemo(() => ({
    mismatch: false, values: state.values,
    change(patch: ChartChoiceValues) {
      setState(previous => previous.view !== view || previous.roster !== roster
        ? previous : { ...previous, values: { ...previous.values, ...patch } });
    },
  }), [roster, state.values, view]);
  return <ChartChoices.Provider value={scope}>{children}</ChartChoices.Provider>;
}

// A benchmark-colored plot has no row-color marks. Only the original
// orientation uses this control: transposing the axis restores model colors.
export function MatrixStyleEditor({ groups, ...props }: ComponentProps<typeof FigureStyleEditor> & {
  groups?: readonly { label: string }[];
}) {
  const choices = useContext(ChartChoices)?.values;
  const byMeasure = groups && choices?.groupAxis !== "benchmark" && choices?.groupColor === "benchmark";
  return <FigureStyleEditor {...props} rows={!byMeasure ? props.rows : props.rows?.map(row => ({
    ...row, offPlot: row.offPlot ?? "请先将柱色切到「按模型配色」，再选择它改色。",
  }))}
  series={byMeasure ? groups.map(({ label }) => ({ id: label, label, paletteRole: "基准", paletteOnly: true })) : undefined} />;
}
