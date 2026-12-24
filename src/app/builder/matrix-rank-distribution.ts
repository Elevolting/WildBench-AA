import type { MetricChartSpec } from "../../shared/charts/chart-spec";
import { isMatrixEvaluationMeasure, type MatrixParticipation } from "./matrix-store";

export type MetricResult =
  | { status: "ranked"; rank: number; value: number }
  | { status: "missing" }
  | { status: "excluded" };

export function rankMatrixColumns(spec: MetricChartSpec, participation: MatrixParticipation) {
  return spec.measures.flatMap((measure, column) => {
    if (!isMatrixEvaluationMeasure(measure)) return [];
    const roster = participation[column];
    const members = roster === undefined ? null : new Set(roster);
    const measured = spec.rows.flatMap((row, index) => {
      const value = row.values[column];
      return (members === null || members.has(index)) && value != null ? [{ index, value }] : [];
    });
    measured.sort((a, b) => measure.better === "higher" ? b.value - a.value : a.value - b.value);
    const ranked = new Map<number, MetricResult>();
    let rank = 0;
    for (const [position, observation] of measured.entries()) {
      if (position === 0 || observation.value !== measured[position - 1].value) rank = position + 1;
      ranked.set(observation.index, { status: "ranked", rank, value: observation.value });
    }
    const results = spec.rows.map((_, index): MetricResult => {
      if (members !== null && !members.has(index)) return { status: "excluded" };
      return ranked.get(index) ?? { status: "missing" };
    });
    return { column, measure, results, measured: measured.length, entered: members?.size ?? spec.rows.length };
  });
}

type RankGroups = [number, number, number, number, number];

export function countRankGroups(results: readonly MetricResult[]): RankGroups {
  const counts: RankGroups = [0, 0, 0, 0, 0];
  for (const result of results) {
    if (result.status === "excluded") counts[4]++;
    else if (result.status === "missing") counts[3]++;
    else if (result.rank === 1) counts[0]++;
    else if (result.rank <= 3) counts[1]++;
    else counts[2]++;
  }
  return counts;
}
