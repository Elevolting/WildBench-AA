import type { CSSProperties } from "react";
import { figureHeaderGroupRuns, type FigureRankColumn } from "../../shared/figure-frame";

export function FigureColumnGroups({ columns, tail = false, style }: {
  columns: readonly (FigureRankColumn | undefined)[];
  tail?: boolean;
  style?: CSSProperties;
}) {
  const runs = figureHeaderGroupRuns(columns);
  if (!runs.length) return null;
  return <tr data-figure-column-groups>
    <th aria-hidden="true" />
    {runs.map(({ label, span }, index) => label
      ? <th key={index} scope="colgroup" colSpan={span} style={{ ...style, overflowWrap: "anywhere", textAlign: "center" }}>{label}</th>
      : <td key={index} aria-hidden="true" />)}
    {tail && <td aria-hidden="true" />}
  </tr>;
}

/** Match HTML colgroups to the actual header spans, and keep author widths
 * on the same leaf columns instead of measuring the text of a group label. */
export function FigureGroupedColumns({ columns, widths, headWidth, tailWidth }: {
  columns: readonly (FigureRankColumn | undefined)[];
  widths?: readonly (number | string)[];
  headWidth?: number;
  tailWidth?: number | null;
}) {
  const groups = figureHeaderGroupRuns(columns);
  if (!groups.length) return null;
  return <>
    <colgroup><col style={{ width: headWidth }} /></colgroup>
    {groups.map((group, index) => {
      const start = groups.slice(0, index).reduce((total, prior) => total + prior.span, 0);
      return <colgroup key={start}>{Array.from({ length: group.span }, (_, offset) =>
        <col key={offset} style={{ width: widths?.[start + offset] }} />)}</colgroup>;
    })}
    {tailWidth !== undefined && <colgroup><col style={{ width: tailWidth ?? undefined }} /></colgroup>}
  </>;
}
