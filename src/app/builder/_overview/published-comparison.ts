import type { RankingDataset } from "../../../shared/ranking";
import { storageDigest } from "../storage-receipts";
import type { PublishedModel } from "./ranking-overview-data";

export const comparisonLimit = 8;
export interface ComparisonOption { token: string; row: PublishedModel }

export function comparisonScope(library: string | null, boardId: string, shared: boolean) {
  return "wildbench.overview.compare.v1:" + JSON.stringify([library, shared ? "snapshot" : "work", boardId]);
}

// Pin the configuration and assay, not a mutable score, rank or display position.
// No name, endpoint, raw score or selection is added to a URL or sent to the API.
export async function comparisonOptions(scope: string, dataset: RankingDataset, rows: readonly PublishedModel[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const row of dataset.models) {
    if (!row.rowId) continue;
    if (seen.has(row.rowId)) duplicates.add(row.rowId);
    seen.add(row.rowId);
  }
  const options = await Promise.all(rows.map(async row => {
    const { rowId, selectionKey, provider, name, endpoint, serviceTier, originalMeasurement } = row;
    const original = dataset.models[row.sourceIndex];
    if (!original || row.hidden || original.hidden || (rowId && duplicates.has(rowId)) ||
        original.rowId !== rowId || original.name !== name || original.provider !== provider ||
        original.endpoint !== endpoint || original.serviceTier !== serviceTier ||
        original.originalIdentity !== row.originalIdentity || original.originalMeasurement !== originalMeasurement ||
        original.score !== row.score || original.cost !== row.cost) return null;
    if (!rowId && !selectionKey.startsWith("model:")) return null;
    const identity = row.originalIdentity ?? row;
    const evaluation = originalMeasurement?.evaluation;
    const token = await storageDigest(JSON.stringify([
      scope, rowId ?? selectionKey, name, provider, endpoint, serviceTier,
      identity.name, identity.provider, identity.endpoint, identity.serviceTier,
      evaluation && [evaluation.modelVersion, evaluation.reasoningEffort, evaluation.dataset,
        evaluation.datasetVersion, evaluation.task, evaluation.date, evaluation.sampleCount,
        evaluation.tools, evaluation.seed, evaluation.sampleRef, originalMeasurement?.source, originalMeasurement?.sourceUrl],
    ]));
    if (!token) throw new Error("无法核对模型身份。");
    return { token, row };
  }));
  const unique = new Map<string, ComparisonOption | null>();
  for (const option of options) {
    if (option) unique.set(option.token, unique.has(option.token) ? null : option);
  }
  return [...unique.values()].filter((option): option is ComparisonOption => option !== null);
}

export function readComparison(raw: string | null): string[] {
  if (raw === null) return [];
  const values: unknown = JSON.parse(raw);
  if (!Array.isArray(values) || values.length > comparisonLimit || new Set(values).size !== values.length ||
      values.some(value => typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value))) {
    throw new TypeError("无法核对本机对比记录。");
  }
  return values;
}

export function comparisonSlots(options: readonly ComparisonOption[], tokens: readonly string[]) {
  return tokens.map(token => ({ token, row: options.find(option => option.token === token)?.row }));
}
