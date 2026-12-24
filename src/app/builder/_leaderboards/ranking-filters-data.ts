import { participantCaption, participantNameFor, participantSearch } from "../../../shared/participant-display";
import { hasParticipantBinding, sameMeasurementIdentity } from "../../../shared/score-measurement";
import { parseDecimalNumber } from "../../../shared/ranking-number";
import type { RankedModel, RankingDataset } from "../../../shared/ranking";
import { defaultTaskCostLabel, taskDurationMinutes, taskUnit } from "../../../shared/ranking-measures";
import { aaTaskSnapshot, taskReleaseMinutes } from "../aa-task-snapshot";
import { historicalExample } from "../ranking-snapshot-data";

const taskKey = (row: Pick<RankedModel, "name" | "provider">) => row.name + "\n" + row.provider;
const taskByModel = new Map(aaTaskSnapshot.map(item => [taskKey(item), item]));
const historicTaskRows = new Map(historicalExample.models.map(row => [taskKey(row), row]));

export const clearedFilters = { q: "", budget: "", minutes: "", vendor: "", api: "", tier: "" } as const;
export const newBoardQuery = {
  ...clearedFilters, snapshot: "", top: "", order: "", scope: "", xscale: "", baseline: "", labels: "",
} as const;

export function serviceLabel(row: Pick<RankedModel, "name" | "endpoint" | "serviceTier" | "participant">): string {
  const caption=participantCaption(row);
  return caption ? row.name+" · "+caption : [row.name, row.endpoint, row.serviceTier].filter(Boolean).join(" · ");
}

/** PK and table can be shown for a filtered list; resolve look-alike labels against the whole board. */
export function rankingLabelFor(roster:readonly RankedModel[]) {
  const name=participantNameFor(roster);
  return (row:Pick<RankedModel,"name"|"endpoint"|"serviceTier"|"participant">)=>row.participant?name(row):serviceLabel(row);
}

interface TaskMeasures {
  cost: number | null;
  costSource: "row" | "snapshot" | null;
  minutes: number | null;
}

export function taskReader(dataset: RankingDataset) {
  const scoreUnit = taskUnit(dataset.metric);
  const counts = new Map<string, number>();
  for (const row of dataset.models) {
    const key = taskKey(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // A shared vendor URL or a matching display alias is not proof of a dated measurement.
  // Only recognize the older original board or its exact per-row provenance and unchanged observation.
  function legacyKey(row: RankedModel): string | null {
    if (hasParticipantBinding(row) || row.endpoint || row.serviceTier || row.originalMeasurement?.evaluation ||
        row.originalIdentity && !sameMeasurementIdentity(row, row.originalIdentity)) return null;
    const key = taskKey(row);
    if (counts.get(key) !== 1) return null;
    const origin = row.originalMeasurement;
    const source = origin?.source ?? dataset.source, url = origin?.sourceUrl ?? dataset.sourceUrl;
    if (origin && (origin.score !== row.score || origin.cost !== row.cost)) return null;
    if (dataset.metric === historicalExample.metric && source === historicalExample.source && url === historicalExample.sourceUrl) {
      const old = historicTaskRows.get(key);
      return old && old.name === row.name && old.provider === row.provider && old.score === row.score && old.cost === row.cost ? key : null;
    }
    const measured = taskByModel.get(key);
    return source === "Artificial Analysis 2026-11 实拍快照（越低越好）" && url === "https://artificialanalysis.ai/" &&
      scoreUnit === "min" && measured?.name === row.name && measured.provider === row.provider &&
      measured.minutes === row.score && row.cost === null ? key : null;
  }
  const costUnit = taskUnit(dataset.costLabel ?? defaultTaskCostLabel);
  return (row: RankedModel): TaskMeasures => {
    const key = legacyKey(row);
    const measured = key ? taskByModel.get(key) : undefined;
    const timeScore = scoreUnit !== null && scoreUnit !== "USD";
    const rowCost = (costUnit === "USD" ? row.cost : null) ?? (scoreUnit === "USD" && row.score >= 0 ? row.score : null);
    const cost = rowCost ?? (timeScore && costUnit === "USD" ? measured?.costUsd ?? null : null);
    const minutes = typeof row.taskMinutes === "number" ? row.taskMinutes : (timeScore ? taskDurationMinutes(row.score, scoreUnit)
      : costUnit !== null && costUnit !== "USD" ? taskDurationMinutes(row.cost, costUnit)
      : row.taskMinutes === null ? null : measured?.minutes ?? (key ? taskReleaseMinutes.get(key) ?? null : null));
    return { cost, costSource: cost === null ? null : rowCost !== null ? "row" : "snapshot", minutes };
  };
}

export function displayedSecondary(row: RankedModel, measures: TaskMeasures): number | null {
  return measures.costSource === "snapshot" ? measures.cost : row.cost;
}

export function taskMeasures(row: RankedModel, dataset: RankingDataset): TaskMeasures {
  return taskReader(dataset)(row);
}

function limit(value: string | null): number | null {
  if (!value) return null;
  const number = parseDecimalNumber(value.trim());
  if (number === null || number < 0) return NaN;
  return number;
}

export function invalidLimits(query: URLSearchParams): string | null {
  if (Number.isNaN(limit(query.get("budget")))) return "请填写有效的每任务预算（美元），可以为 0。";
  if (Number.isNaN(limit(query.get("minutes")))) return "请填写有效的每任务耗时（分钟），可以为 0。";
  return null;
}

export function rankingFilter(dataset: RankingDataset, query: URLSearchParams) {
  return rankingQuery(dataset, query, serviceLabel).match;
}

/** Limit discovery to the selected label. Measurements always refer to the original row. */
export function rankingQuery(dataset: RankingDataset, query: URLSearchParams, label: (row: RankedModel) => string) {
  const term = (query.get("q") ?? "").trim().toLowerCase();
  const tokens = term.split(/\s+/);
  const provider = query.get("vendor");
  const tier = query.get("tier");
  const api = query.get("api");
  const budget = limit(query.get("budget"));
  const duration = limit(query.get("minutes"));
  const measure = taskReader(dataset);
  function match(row: RankedModel): boolean {
    if (term) {
      const text = (label(row) + " " + row.provider).toLowerCase();
      if (row.participant) {
        const publicText = text + " " + participantSearch(row).toLowerCase();
        if (!tokens.every(token => publicText.includes(token))) return false;
      } else if (!text.includes(term)) return false;
    }
    if (provider && provider !== row.provider) return false;
    if (tier && tier !== row.serviceTier) return false;
    if (api && api !== (row.publicApi === null ? "unknown" : row.publicApi ? "public" : "private")) return false;
    if (budget === null && duration === null) return true;
    const { cost, minutes } = measure(row);
    return (budget === null || cost !== null && cost <= budget)
      && (duration === null || minutes !== null && minutes <= duration);
  }
  return { match, measure };
}
