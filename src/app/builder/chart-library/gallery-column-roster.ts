import { participantViewFields } from "../../../shared/participant-display";
import type { MetricRow } from "../../../shared/charts/chart-spec";
import { chartLabelsForObservations } from "../_leaderboards/ranking-chart-labels";

/** Compute display identity once against the whole authored roster, before an
 * individual metric hides nulls or sorts differently. This is not a work ID. */
export function galleryColumnRosterLabels(rows: readonly MetricRow[], sourcePositions?: readonly number[]) {
  return chartLabelsForObservations(rows.map((row, i) => ({
    ...participantViewFields(row), name: row.name, provider: row.provider, score: 0, cost: null, publicApi: row.publicApi ?? null,
    rowId: "gallery-source-" + String(sourcePositions?.[i] ?? i).padStart(4, "0"),
    sourceObservation: row.sourceObservation,
  })));
}
