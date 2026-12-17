import type { RankingDataset } from "../../shared/ranking";
import historical from "./example.json";
import selected from "./aa-intelligence-2026-12-16.json";
import astra from "./aa-astra-2026-12-16.json";

export const HISTORICAL_EXAMPLE_WORK = "default-example";
export const CURRENT_EXAMPLE_WORK = "example-aa-2026-12-16";
export const CURRENT_EXAMPLE_SNAPSHOT = "aa-intelligence-2026-12-16";
export const ASTRA_COMPARISON_SNAPSHOT = "aa-astra-2026-12-16";
export const historicalExample: RankingDataset = historical;

// Keep the supplied snapshot bytes and measured row fields untouched. The
// separately dated display title is shared by live views and portable export.
export const currentExample: RankingDataset = {
  ...selected, title: "智能指数精选 · 2026-12-16", sortDirection: "desc",
  studioSubtitle: { primary: { preset: "source" } },
};
export const astraComparison: RankingDataset = {
  ...astra, title: "Astra 6.3 / 6.2 档位 · 2026-12-16", sortDirection: "desc",
  studioSubtitle: { primary: { preset: "source" } },
};

export function exampleWorkId(dataset: Pick<RankingDataset, "title" | "source" | "sourceUrl">) {
  return dataset.title === currentExample.title && dataset.source === currentExample.source &&
    dataset.sourceUrl === currentExample.sourceUrl ? CURRENT_EXAMPLE_WORK : HISTORICAL_EXAMPLE_WORK;
}


/** A dated built-in provides its own source subtitle only as a fallback when
 * there is no printed source footer. Never match or rewrite authored text. */
export function datedSubtitleWithoutPrintedSource(dataset: RankingDataset): RankingDataset["studioSubtitle"] | undefined {
  const original = dataset.studioSubtitle;
  if (original?.primary?.preset !== "source" || original.primary.text !== undefined) return;
  if (![currentExample, astraComparison].some(dated =>
    dataset.title === dated.title && dataset.source === dated.source && dataset.sourceUrl === dated.sourceUrl)) return;
  return { ...original, primary: { preset: "hidden" } };
}
