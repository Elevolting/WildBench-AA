import benchmarkData from "./published-benchmark-data.json";
import type { ModelIdentity } from "./model-preset-entries";

interface PublishedBenchmarkResult {
  title: string;
  metrics: string;
  source: string;
  sourceUrl: string;
}

function modelKey(provider: string, name: string): string {
  return JSON.stringify([provider.trim().toLowerCase(), name.trim().toLowerCase()]);
}

const recordsByModel = new Map<string, readonly PublishedBenchmarkResult[]>(benchmarkData.map(({ provider, name, results }) => [
  modelKey(provider, name),
  results.map(([title, metrics, source, sourceUrl]) => ({ title, metrics, source, sourceUrl })),
]));

export function publishedBenchmarkResults(model: ModelIdentity): readonly PublishedBenchmarkResult[] {
  return recordsByModel.get(modelKey(model.provider, model.name)) ?? [];
}
