import type { MetricChartSpec } from "../../shared/charts/chart-spec";
import type { MatrixParticipation } from "./matrix-store";

export interface SensitivityRow {
  index: number;
  rawA: number;
  rawB: number;
  a: number;
  b: number;
}

const roundoff = Number.EPSILON * 32;

export function sensitivityScore(row: SensitivityRow, weightA: number): number {
  return row.b + (row.a - row.b) * weightA;
}

export function sensitivityLeaders(rows: readonly SensitivityRow[], weightA: number) {
  const scores = rows.map(row => sensitivityScore(row, weightA));
  const score = Math.max(...scores);
  return { score, leaders: rows.filter((_, i) => score - scores[i] <= roundoff) };
}

export function prepareSensitivity(spec: MetricChartSpec, participation: MatrixParticipation, a: number, b: number) {
  const rosterA = participation[a] === undefined ? null : new Set(participation[a]);
  const rosterB = participation[b] === undefined ? null : new Set(participation[b]);
  let excluded = 0;
  let missing = 0;
  const common = spec.rows.flatMap((row, index) => {
    if ((rosterA && !rosterA.has(index)) || (rosterB && !rosterB.has(index))) {
      excluded++;
      return [];
    }
    const rawA = row.values[a];
    const rawB = row.values[b];
    if (rawA == null || rawB == null) {
      missing++;
      return [];
    }
    return [{ index, rawA, rawB }];
  });
  const valuesA = common.map(row => row.rawA);
  const valuesB = common.map(row => row.rawB);
  const minA = Math.min(...valuesA), maxA = Math.max(...valuesA);
  const minB = Math.min(...valuesB), maxB = Math.max(...valuesB);
  const betterA = spec.measures[a].better;
  const betterB = spec.measures[b].better;
  const rows: SensitivityRow[] = common.map(row => ({
    ...row,
    a: minA === maxA ? 0.5 : (betterA === "higher" ? row.rawA - minA : maxA - row.rawA) / (maxA - minA),
    b: minB === maxB ? 0.5 : (betterB === "higher" ? row.rawB - minB : maxB - row.rawB) / (maxB - minB),
  }));
  return { rows, excluded, missing, constantA: minA === maxA, constantB: minB === maxB };
}

export function sensitivityEnvelope(rows: readonly SensitivityRow[]) {
  const bounds = rows.flatMap(row => {
    let start = 0;
    let end = 1;
    for (const other of rows) {
      const initial = row.b - other.b;
      const slope = row.a - other.a - initial;
      if (Math.abs(slope) <= roundoff) {
        if (initial < -roundoff) return [];
        continue;
      }
      const intersection = -initial / slope;
      if (slope > 0) start = Math.max(start, intersection);
      else end = Math.min(end, intersection);
      if (start > end + roundoff) return [];
    }
    return [Math.min(1, start), Math.max(0, end)];
  });
  const points = [0, ...bounds, 1].sort((a, b) => a - b).filter((x, i, sorted) => i === 0 || x - sorted[i - 1] > roundoff);
  const segments = points.slice(1).map((end, index) => {
    const start = points[index];
    return { start, end, leaders: sensitivityLeaders(rows, (start + end) / 2).leaders };
  });
  const junctions = points.map(point => ({ point, ...sensitivityLeaders(rows, point) }));
  const tiesAtPoint = junctions.filter(({ leaders }, i) => {
    const neighbor = [segments[i - 1], segments[i]].filter(Boolean);
    return leaders.length > 1 && neighbor.some(segment => segment.leaders.length !== leaders.length);
  });
  return { segments, junctions, tiesAtPoint };
}
