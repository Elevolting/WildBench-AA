import { releasePresets } from "./chart-library/release-presets";
import { formatValue } from "./chart-library/chart-spec";
import { LEADERBOARD_PRESETS } from "./leaderboard-presets";
import { publishedBenchmarkResults } from "./published-benchmark-records";
import { historicalBenchmarks } from "./historical-model-library";
import { omniDocBenchmarks } from "./omnidoc-library";
import { agentBenchmarkResults } from "./agent-benchmark-results";
import type { ModelIdentity, ModelPreset } from "./model-preset-entries";

export interface BenchmarkRecord {
  title: string;
  metrics: string;
  source: string;
  sourceUrl: string;
}

const archived = new Map<string, BenchmarkRecord[]>();
function identity({ name, provider }: ModelIdentity) {
  return JSON.stringify([provider.trim().toLowerCase(), name.trim().toLowerCase()]);
}
function addRecord(model: ModelIdentity, record: BenchmarkRecord) {
  const key = identity(model);
  const previous = archived.get(key);
  if (previous) previous.push(record);
  else archived.set(key, [record]);
}
function hasDatedSource(url: string, attribution: string) {
  return /^https?:\/\//.test(url) && !/示例|占位|模拟|模板/.test(attribution);
}
for (const { dataset, id } of LEADERBOARD_PRESETS) {
  if (id === "lmarena-coding" || !hasDatedSource(dataset.sourceUrl, dataset.source)) continue;
  for (const model of dataset.models) {
    const values = [`${dataset.metric}：${model.score}`];
    if (model.ci != null) values.push(`置信区间半宽：±${model.ci}`);
    if (model.votes != null) values.push(`票数：${model.votes}`);
    if (model.cost != null && dataset.costLabel) values.push(`${dataset.costLabel}：${model.cost}`);
    addRecord(model, { title: dataset.title, metrics: values.join(" · "), source: dataset.source, sourceUrl: dataset.sourceUrl });
  }
}
for (const { spec } of releasePresets) {
  if (!("measures" in spec) || !hasDatedSource(spec.referenceUrl, spec.source)) continue;
  for (const row of spec.rows) {
    const values = spec.measures.flatMap((measure, index) => {
      const value = row.values[index];
      return value == null ? [] : [measure.label + "：" + formatValue(value, measure.format)];
    });
    if (values.length) addRecord(row, { title: spec.title, metrics: values.join(" · "), source: spec.source, sourceUrl: spec.referenceUrl });
  }
}

const cache = new WeakMap<ModelPreset, readonly BenchmarkRecord[]>();
export function benchmarksForModel(model: ModelPreset): readonly BenchmarkRecord[] {
  const previous = cache.get(model);
  if (previous) return previous;
  const records = [
    ...publishedBenchmarkResults(model), ...historicalBenchmarks(model), ...omniDocBenchmarks(model), ...agentBenchmarkResults(model),
    ...(archived.get(identity(model)) ?? []),
    ...(model.references?.historical ? historicalBenchmarks(model.references.historical) : []),
    ...(model.references?.omniDoc ? omniDocBenchmarks(model.references.omniDoc) : []),
  ];
  const results = [...new Map(records.map(record => [JSON.stringify([record.sourceUrl, record.title, record.metrics, record.source]), record])).values()];
  cache.set(model, results);
  return results;
}
