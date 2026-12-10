import { useSyncExternalStore } from "react";
import { aaTaskSnapshot, taskReleaseMinutes } from "./aa-task-snapshot";
import { LEADERBOARD_PRESETS } from "./leaderboard-presets";
import { secondaryMeasure, type RankedModel, type RankingDataset } from "./model-ranking";

export type BrowserTab = "index" | "cost" | "compare" | "table";

const routeEvent = "wildbench-ranking-view";
function subscribe(notify: () => void) {
  window.addEventListener("popstate", notify);
  window.addEventListener(routeEvent, notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener(routeEvent, notify);
  };
}

export function useRankingQuery(): URLSearchParams {
  const query = useSyncExternalStore(subscribe, () => window.location.search, () => "");
  return new URLSearchParams(query);
}

export function changeRankingQuery(changes: Record<string, string>): void {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(null, "", url);
  window.dispatchEvent(new Event(routeEvent));
}

export function currentTab(query: URLSearchParams): BrowserTab {
  const tab = query.get("tab");
  return tab === "cost" || tab === "compare" || tab === "table" ? tab : "index";
}

export function builtinSnapshot(id: string, example: RankingDataset): RankingDataset | undefined {
  return id === "default" ? example : LEADERBOARD_PRESETS.find(preset => preset.id === id)?.dataset;
}

function sameRanking(a: RankingDataset, b: RankingDataset): boolean {
  if (a.title !== b.title || a.source !== b.source || a.sourceUrl !== b.sourceUrl || a.metric !== b.metric ||
      a.costLabel !== b.costLabel || a.displayOrder !== b.displayOrder || (a.sortDirection ?? "desc") !== (b.sortDirection ?? "desc") ||
      a.models.length !== b.models.length || JSON.stringify(a.studioSubtitle) !== JSON.stringify(b.studioSubtitle)) return false;
  return a.models.every((row: RankedModel, i) => {
    const ref: RankedModel = b.models[i];
    return row.name === ref.name && row.provider === ref.provider && row.score === ref.score && row.cost === ref.cost &&
      row.publicApi === ref.publicApi && row.ci === ref.ci && row.votes === ref.votes && row.featured === ref.featured &&
      !row.hidden && row.customColor === ref.customColor && row.endpoint === ref.endpoint &&
      row.serviceTier === ref.serviceTier && row.taskMinutes === ref.taskMinutes &&
      JSON.stringify(row.originalMeasurement) === JSON.stringify(ref.originalMeasurement);
  });
}

export function snapshotId(dataset: RankingDataset, example: RankingDataset): string | undefined {
  if (sameRanking(dataset, example)) return "default";
  return LEADERBOARD_PRESETS.find(preset => sameRanking(dataset, preset.dataset))?.id;
}

export function serviceLabel(row: RankedModel): string {
  return [row.name, row.endpoint, row.serviceTier].filter(Boolean).join(" · ");
}

export function taskMeasures(row: RankedModel, dataset: RankingDataset) {
  const benchmark = !row.endpoint && !row.serviceTier && (dataset.sourceUrl === "https://artificialanalysis.ai/leaderboards/models" ||
    dataset.title === "AA 任务耗时榜 (Time per Task · 分钟)" && dataset.sourceUrl === "https://artificialanalysis.ai/");
  const measured = benchmark ? aaTaskSnapshot.find(item => item.name === row.name && item.provider === row.provider) : undefined;
  const release = benchmark && taskReleaseMinutes.get(row.name + "\n" + row.provider);
  const axis = dataset.costLabel ?? "每任务成本（USD）";
  const taskPrice = secondaryMeasure(dataset.costLabel).unit === "USD" && /任务|task/i.test(axis);
  const timeScore = /分钟\s*\/\s*任务|minutes?\s*(?:per|\/)\s*task/i.test(dataset.metric);
  return { cost: timeScore ? measured?.costUsd ?? null : taskPrice ? row.cost : null,
    minutes: row.taskMinutes ?? (timeScore ? row.score : measured?.minutes ?? (release || null)) };
}

export function matchesRankingQuery(row: RankedModel, dataset: RankingDataset, query: URLSearchParams): boolean {
  const term = (query.get("q") ?? "").trim().toLowerCase();
  if (term && !(serviceLabel(row) + " " + row.provider).toLowerCase().includes(term)) return false;
  if (query.get("vendor") && query.get("vendor") !== row.provider) return false;
  if (query.get("tier") && query.get("tier") !== row.serviceTier) return false;
  const api = query.get("api");
  if (api && api !== (row.publicApi === null ? "unknown" : row.publicApi ? "public" : "private")) return false;
  const { cost, minutes } = taskMeasures(row, dataset);
  const fits = (value: number | null, limit: string | null) => !limit ||
    (value !== null && Number.isFinite(Number(limit)) && value <= Number(limit) && Number(limit) >= 0);
  return fits(cost, query.get("budget")) && fits(minutes, query.get("minutes"));
}
