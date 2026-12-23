import { participantCaption, participantNameFor, participantSearch } from "../../../shared/participant-display";
import { hasParticipantBinding } from "../../../shared/score-measurement";
import { parseDecimalNumber } from "../../../shared/ranking-number";
import type { RankedModel, RankingDataset } from "../../../shared/ranking";
import { defaultTaskCostLabel, taskDurationMinutes, taskUnit } from "../../../shared/ranking-measures";
import { aaTaskSnapshot, taskReleaseMinutes } from "../aa-task-snapshot";

const taskByModel = new Map(aaTaskSnapshot.map(item => [item.name + "\n" + item.provider, item]));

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
  const timeSnapshot = dataset.sourceUrl === "https://artificialanalysis.ai/" &&
    (dataset.title === "AA 任务耗时榜 (Time per Task · 分钟)" || dataset.source === "Artificial Analysis 2026-11 实拍快照（越低越好）");
  const benchmark = dataset.sourceUrl === "https://artificialanalysis.ai/leaderboards/models" || timeSnapshot;
  const scoreUnit = taskUnit(dataset.metric);
  const costUnit = taskUnit(dataset.costLabel ?? defaultTaskCostLabel);
  return (row: RankedModel): TaskMeasures => {
    const key = benchmark && !hasParticipantBinding(row) && !row.endpoint && !row.serviceTier ? row.name + "\n" + row.provider : null;
    const measured = key ? taskByModel.get(key) : undefined;
    const timeScore = scoreUnit !== null && scoreUnit !== "USD";
    const rowCost = (costUnit === "USD" ? row.cost : null) ?? (scoreUnit === "USD" && row.score >= 0 ? row.score : null);
    const cost = rowCost ?? (timeScore && costUnit === "USD" ? measured?.costUsd ?? null : null);
    const minutes = row.taskMinutes ?? (timeScore ? taskDurationMinutes(row.score, scoreUnit)
      : costUnit !== null && costUnit !== "USD" ? taskDurationMinutes(row.cost, costUnit)
      : measured?.minutes ?? (key ? taskReleaseMinutes.get(key) ?? null : null));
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
  const term = (query.get("q") ?? "").trim().toLowerCase();
  const provider = query.get("vendor");
  const tier = query.get("tier");
  const api = query.get("api");
  const budget = limit(query.get("budget"));
  const duration = limit(query.get("minutes"));
  const measure = budget === null && duration === null ? null : taskReader(dataset);
  return (row: RankedModel): boolean => {
    if (term) {
      const text=(serviceLabel(row)+" "+row.provider).toLowerCase();
      if (row.participant) {
        const publicText=text+" "+participantSearch(row).toLowerCase();
        if(!term.split(/\s+/).every(token=>publicText.includes(token)))return false;
      } else if (!text.includes(term)) return false;
    }
    if (provider && provider !== row.provider) return false;
    if (tier && tier !== row.serviceTier) return false;
    if (api && api !== (row.publicApi === null ? "unknown" : row.publicApi ? "public" : "private")) return false;
    if (!measure) return true;
    const { cost, minutes } = measure(row);
    return (budget === null || cost !== null && cost <= budget)
      && (duration === null || minutes !== null && minutes <= duration);
  };
}
