import benchmarkData from "./agent-benchmark-results-data.json";
import runData from "./swe-bench-runs-data.json";
import type { ModelIdentity, ModelPreset } from "./model-preset-entries";

interface AgentBenchmarkResult {
  title: string;
  metrics: string;
  source: string;
  sourceUrl: string;
}

interface BenchmarkRun {
  split: string;
  resolved: number;
  date: string;
  run: string;
  agent: string;
  model: string;
  effort: string | null;
  checked: boolean;
  sourceUrl: string;
}

interface PublishedRun extends BenchmarkRun {
  id: string;
  agentOrg: string | null;
  modelOrg: string | null;
  configuration: string;
  authorSource: string | null;
}

const datasetInfo: ReadonlyMap<string, { name: string; tasks: number }> = new Map([
  ["verified", { name: "Verified", tasks: 500 }],
  ["bash-only", { name: "Verified · Bash Only", tasks: 500 }],
  ["lite", { name: "Lite", tasks: 300 }],
  ["test", { name: "Full", tasks: 2294 }],
  ["multilingual", { name: "Multilingual", tasks: 300 }],
  ["multimodal-v1", { name: "Multimodal v1 · Test", tasks: 517 }],
]);

// Percentages are copied from the official leaderboard snapshot at 193160a463a435d05cf44a1fa9dc5eac832113c3.
// Each entry links to the matching submission directory in the official experiments repository.
const runsByIdentity: ReadonlyMap<string, readonly BenchmarkRun[]> = new Map(
  Object.entries(benchmarkData).map(([identity, runs]) => [identity.toLowerCase(), runs]),
);

function datasetFor(split: string) {
  const dataset = datasetInfo.get(split);
  if (!dataset) throw new RangeError(`Unknown SWE-bench dataset split: ${split}`);
  return dataset;
}

function formatBenchmarkRun(run: BenchmarkRun): AgentBenchmarkResult {
  const dataset = datasetFor(run.split);
  const setup = run.effort ? `${run.model}（${run.effort}）` : run.model;
  return {
    title: `SWE-bench ${dataset.name} · ${run.run}`,
    metrics: `已解决 ${run.resolved}% · 数据集 ${dataset.tasks} 题 · ${run.date} · 运行工具 ${run.agent} · 模型 ${setup}`,
    source: run.checked ? "SWE-bench 官方榜单 · 团队执行或复核" : "SWE-bench 官方榜单 · 收录提交",
    sourceUrl: run.sourceUrl,
  };
}

const publishedRuns: readonly PublishedRun[] = runData;
const publishedRunById = new Map(publishedRuns.map(run => [`swe-run:${run.id}`, run]));
const runIdentities = publishedRuns.map(run => ({
  run,
  split: datasetFor(run.split).name,
  name: `${run.run} · ${datasetFor(run.split).name} · ${run.date}`,
  provider: run.agentOrg ?? "SWE-bench 提交",
}));
const runNameCounts = new Map<string, number>();
for (const { name, provider } of runIdentities) {
  const key = JSON.stringify([provider, name]);
  runNameCounts.set(key, (runNameCounts.get(key) ?? 0) + 1);
}

export const SWE_BENCH_RUN_CARDS: readonly ModelPreset[] = runIdentities.map(({ run, split, name, provider }) => {
  const sharesName = (runNameCounts.get(JSON.stringify([provider, name])) ?? 0) > 1;
  return {
    id: `swe-run:${run.id}`,
    name: sharesName ? `${name} · ${run.configuration.replace(/^System: Attempts - /, "尝试次数 ")}` : name,
    provider,
    timelineDate: { value: run.date, kind: "submission" },
    keywords: [`SWE-bench ${split}`, run.run, run.agent, run.model, run.modelOrg, run.effort, run.configuration].filter(Boolean).join(" "),
    note: "评测运行记录",
    details: {
      version: split,
      purpose: "记录官方榜单中的一次软件工程评测提交",
      sourceKind: "reference",
      sourceUrl: run.sourceUrl,
      relatedSources: run.authorSource ? [{ label: "提交者登记的项目或模型来源", url: run.authorSource }] : [],
      facts: [
        { label: "官方记录名", value: run.run },
        { label: "提交日期", value: run.date },
        { label: "运行工具", value: run.agent },
        { label: "提交团队", value: run.agentOrg ?? "未披露" },
        { label: "模型", value: run.model === "Undisclosed" ? "未披露" : run.model === "Multiple" ? "多个模型" : run.model },
        ...(run.modelOrg ? [{ label: "模型来源机构", value: run.modelOrg }] : []),
        ...(run.effort ? [{ label: "推理档位", value: run.effort }] : []),
        ...(run.configuration ? [{ label: "运行设置", value: run.configuration }] : []),
      ],
    },
  };
});

export function agentBenchmarkResults(model: ModelIdentity & { id?: string }): readonly AgentBenchmarkResult[] {
  const run = model.id ? publishedRunById.get(model.id) : undefined;
  if (run) return [formatBenchmarkRun(run)];
  const projectRuns = runsByIdentity.get(`${model.provider.trim()}:${model.name.trim()}`.toLowerCase()) ?? [];
  return projectRuns.map(formatBenchmarkRun);
}
