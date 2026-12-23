import { OPENROUTER_DIRECTORY } from "./openrouter-directory";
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

// Keep the source classification outside the four-field archive/read-only reference format.
const weeklyUsage = new WeakSet<BenchmarkRecord>();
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
    const record = { title: dataset.title, metrics: values.join(" · "), source: dataset.source, sourceUrl: dataset.sourceUrl };
    if (id === "openrouter-weekly") weeklyUsage.add(record);
    addRecord(model, record);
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

const publicEndpoints = new Map(OPENROUTER_DIRECTORY.map(card => [card.id, card]));
interface RecordGroups { all: readonly BenchmarkRecord[]; measurements: readonly BenchmarkRecord[]; usage: readonly BenchmarkRecord[] }
const empty: RecordGroups = { all: [], measurements: [], usage: [] };
const cache = new WeakMap<ModelPreset, RecordGroups>();

export function isEndpointRecord(model: Pick<ModelPreset, "id">): boolean {
  return model.id.startsWith("openrouter:");
}

function scopedRecords(model: ModelPreset): RecordGroups {
  // An authored card is an independent identity, even with the exact same
  // visible publisher/name as a built-in. Its URL/version is not an assay
  // binding, so public history must not be attached by the display-name index.
  if (model.id.startsWith("custom:") || isEndpointRecord(model)) return empty;
  return modelRecords(model);
}

export function benchmarksForModel(model: ModelPreset): readonly BenchmarkRecord[] {
  return scopedRecords(model).measurements;
}

export function usageStatisticsForModel(model: ModelPreset): readonly BenchmarkRecord[] {
  return scopedRecords(model).usage;
}

/** All current sources are keyed by models, repositories or runs, not the serving endpoint.
 * Keep those references readable without turning an endpoint into a measured model.
 * Resolve only an actual directory card, never an arbitrary alias or supplied URL. */
export function relatedEndpointModelRecords(model: Pick<ModelPreset, "id">): readonly BenchmarkRecord[] {
  const card = publicEndpoints.get(model.id);
  return card ? modelRecords(card).all : [];
}

function modelRecords(model: ModelPreset): RecordGroups {
  const previous = cache.get(model);
  if (previous) return previous;
  const records = [
    ...publishedBenchmarkResults(model), ...historicalBenchmarks(model), ...omniDocBenchmarks(model), ...agentBenchmarkResults(model),
    ...(archived.get(identity(model)) ?? []),
    ...(model.references?.historical ? historicalBenchmarks(model.references.historical) : []),
    ...(model.references?.omniDoc ? omniDocBenchmarks(model.references.omniDoc) : []),
  ];
  const results = [...new Map(records.map(record => [JSON.stringify([record.sourceUrl, record.title, record.metrics, record.source]), record])).values()];
  const usage = results.filter(record => weeklyUsage.has(record));
  const groups = { all: results, usage, measurements: usage.length ? results.filter(record => !weeklyUsage.has(record)) : results };
  cache.set(model, groups);
  return groups;
}
