import type { RankedModel } from "../../shared/ranking";
import type { AstraCardReference } from "./astra-standard-observations";
import { ASTRA_COMPARISON_SNAPSHOT, astraComparison, historicalExample } from "./ranking-snapshot-data";

type SourceSelection = "2026-12-16" | "2026-11-29";
function readSelection(ref: AstraCardReference, selectedOn: SourceSelection) {
  const dated = selectedOn === "2026-12-16";
  const dataset = dated ? astraComparison : historicalExample;
  const snapshot = dated ? ASTRA_COMPARISON_SNAPSHOT : "default";
  const observations = ref.observations.flatMap(({configuration,cardId,kind}) => {
    const name = `GPT-${ref.generation} Astra (${configuration})`;
    // The older frozen board predates row IDs. Match only its own unique, exact name + publisher.
    // A user board, aliases, a monthly timing table or a future observation are never input here.
    const id = `aa-20261216-gpt-${ref.generation.replace(".","-")}-astra-${configuration}`;
    const matches = dataset.models.filter(r => r.provider === "OpenAI" && r.name === name && (!dated || r.rowId === id));
    if (matches.length !== 1) return [];
    const row: RankedModel = matches[0];
    return [{ configuration, kind, cardId, sourceRowId: row.rowId ?? null,
      referenceKey: JSON.stringify([snapshot, row.rowId ?? [row.provider,row.name]]),
      index: row.score, usdPerTask: row.cost ?? null, minutesPerTask: row.taskMinutes ?? null,
      source: row.originalMeasurement?.source ?? dataset.source, sourceUrl: row.originalMeasurement?.sourceUrl ?? dataset.sourceUrl }];
  });
  return { selectedOn, snapshot, metric: dataset.metric, metricVersion: null, source: dataset.source, sourceUrl: dataset.sourceUrl, observations };
}

// Historical selection dates are neither run timestamps nor retrospective releases of today's index.
export function archivedAstraSelections(ref: AstraCardReference) {
  return [readSelection(ref,"2026-12-16"),readSelection(ref,"2026-11-29")] as const;
}
