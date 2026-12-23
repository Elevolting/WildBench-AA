import type { SubmissionReference } from "../../shared/participant-submission-scope";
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

type BenchmarkIdentity = ModelIdentity & Partial<Pick<ModelPreset, "id" | "details" | "references">>;
type RunRole = "submission" | "project" | "model";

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

function formatBenchmarkRun(run: BenchmarkRun & { configuration?: string }, role: RunRole): AgentBenchmarkResult {
  const dataset = datasetFor(run.split);
  const modelLabel = run.model === "Undisclosed" ? "未披露" : run.model === "Multiple" ? "多个模型" : run.model;
  const setup = run.effort ? `${modelLabel}（${run.effort}）` : modelLabel;
  const context = role === "model" ? " · 含该模型的运行" : role === "project" ? " · 关联工具的运行" : "";
  const settings = run.configuration
    ? ` · 运行设置 ${run.configuration.replace(/^System: Attempts - /, "尝试次数 ")}`
    : "";
  return {
    title: `SWE-bench ${dataset.name}${context} · ${run.run}`,
    metrics: `已解决 ${run.resolved}% · 数据集 ${dataset.tasks} 题 · ${run.date} · 运行工具 ${run.agent} · 模型 ${setup}${settings}`,
    source: run.checked ? "SWE-bench 官方榜单 · 团队执行或复核" : "SWE-bench 官方榜单 · 收录提交",
    sourceUrl: run.sourceUrl,
  };
}

const publishedRuns: readonly PublishedRun[] = runData;
const publishedRunById = new Map(publishedRuns.map(run => [`swe-run:${run.id}`, run]));

function normalizedIdentity({ name, provider }: ModelIdentity): string {
  const publisher = provider.normalize("NFKC").trim().toLowerCase().replace(/[\s_.-]+/g, "");
  const organization = publisher === "googledeepmind" ? "google" : publisher === "mistralai" ? "mistral" : publisher;
  const label = name.normalize("NFKC").trim().toLowerCase();
  const groundedName = organization === "anthropic"
    ? label.replace(/^claude[ -]+(\d+(?:\.\d+)?)[ -]+(opus|sonnet|haiku)\b/, "claude $2 $1")
    : label;
  return JSON.stringify([organization, groundedName.replace(/[\s_-]+/g, "")]);
}

function projectIdentity(run: PublishedRun): string | undefined {
  if (run.agentOrg === "SWE-agent") {
    if (run.agent === "mini-SWE-agent") return "swe-agent:mini-swe-agent";
    if (["SWE-agent", "SWE-agent 1.0", "SWE-agent Multimodal", "SWE-agent JavaScript"].includes(run.agent)) return "swe-agent:swe-agent";
  }
  if (run.agent === "OpenHands" && ["OpenHands", "Qwen"].includes(run.agentOrg ?? "")) return "openhands:openhands";
  if (run.agent === "OpenHands-Versa" && run.agentOrg === "OpenHands") return "openhands:openhands";
  if (run.agent === "TRAE" && run.authorSource === "https://github.com/bytedance/trae-agent") return "bytedance:trae agent";
  if (run.agent === "TRAE" && run.authorSource === "https://www.trae.ai/") return "trae:trae";
}

// Spelling and configuration aliases verified against the named checkpoints or providers.
const namedModelAliases: ReadonlyMap<string, ModelIdentity> = new Map([
  ["Qwen:Qwen3-Coder 480B/A35B Instruct", { provider: "Qwen", name: "Qwen3-Coder-480B-A35B-Instruct" }],
  ["Meta:Llama 4 Maverick Instruct", { provider: "Meta", name: "Llama-4-Maverick-17B-128E-Instruct" }],
  ["Meta:Llama 4 Scout Instruct", { provider: "Meta", name: "Llama-4-Scout-17B-16E-Instruct" }],
  ["mistral:Devstral Small (2512)", { provider: "Mistral", name: "Devstral-Small-2-24B-Instruct-2512" }],
  ["mistral:Devstral (2512)", { provider: "Mistral", name: "Devstral 2 2512" }],
  ["deepseek:DeepSeek V3.2 Reasoner", { provider: "DeepSeek", name: "DeepSeek-V3.2" }],
  ["Anthropic:Claude 3.7 Sonnet w/ Review Heavy", { provider: "Anthropic", name: "Claude 3.7 Sonnet" }],
]);

function modelIdentity(run: PublishedRun): string | undefined {
  if (run.agentOrg === "Amazon Nova" && run.model === "Amazon.nova Premier v1:0") {
    return normalizedIdentity({ provider: "Amazon", name: "Nova Premier 1.0" });
  }
  if (!run.modelOrg || /\b(?:multiple|undisclosed)\b|\s[+&]\s/i.test(run.model)) return;
  const identity = namedModelAliases.get(`${run.modelOrg}:${run.model}`) ?? { provider: run.modelOrg, name: run.model };
  return normalizedIdentity(identity);
}

function legacySubmissionKey(run: BenchmarkRun): string {
  return JSON.stringify([run.split, run.date, run.sourceUrl, run.run, run.model, run.resolved]);
}

const publishedRunsBySubmission = new Map(publishedRuns.map(run => [legacySubmissionKey(run), run]));
const projectRuns = new Map<string, Map<string, BenchmarkRun & { configuration?: string }>>();
const modelRuns = new Map<string, PublishedRun[]>();
for (const [identity, rows] of runsByIdentity) {
  const matching = new Map(rows.map(run => {
    const key = legacySubmissionKey(run);
    const submission = publishedRunsBySubmission.get(key);
    return [submission?.id ?? key, submission ?? run];
  }));
  projectRuns.set(identity, matching);
}
for (const run of publishedRuns) {
  const project = projectIdentity(run);
  if (project) {
    const matching = projectRuns.get(project) ?? new Map<string, PublishedRun>();
    matching.set(run.id, run);
    projectRuns.set(project, matching);
  }
  const model = modelIdentity(run);
  if (model) {
    const matching = modelRuns.get(model) ?? [];
    matching.push(run);
    modelRuns.set(model, matching);
  }
}

function modelKeys(model: BenchmarkIdentity): ReadonlySet<string> {
  const locators = [model.details?.sourceUrl, model.references?.historical?.details?.sourceUrl];
  const repositories = locators.flatMap(url => {
    const [, name] = /^https:\/\/huggingface\.co\/[\w.-]+\/([\w.-]+)(?:[/?#]|$)/i.exec(url ?? "") ?? [];
    return name ? [name] : [];
  });
  const releases = model.references?.releases?.flatMap(row => {
    const version = row.details?.version;
    return version && /^[\w.-]+$/.test(version) ? [version] : [];
  }) ?? [];
  return new Set([model.name, ...repositories, ...releases].map(name => normalizedIdentity({ provider: model.provider, name })));
}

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

export function agentBenchmarkResults(model: BenchmarkIdentity): readonly AgentBenchmarkResult[] {
  const run = model.id ? publishedRunById.get(model.id) : undefined;
  if (run) return [formatBenchmarkRun(run, "submission")];
  const project = projectRuns.get(`${model.provider.trim()}:${model.name.trim()}`.toLowerCase());
  if (project) return [...project.values()].map(result => formatBenchmarkRun(result, "project"));
  const matching = [...new Set([...modelKeys(model)].flatMap(key => modelRuns.get(key) ?? []))];
  return matching.map(result => formatBenchmarkRun(result, "model"));
}

/** Separate from model/project search: reading details requires the exact individual
 * submission card ID. Current sources do not declare a complete measurement recipe. */
export function readSubmissionReference(id: string): SubmissionReference | undefined {
  const r = publishedRunById.get(id);
  if (!r) return undefined;
  const split = datasetFor(r.split);
  return {id,split:r.split,splitLabel:split.name,splitSize:split.tasks,title:r.run,date:r.date,resolved:r.resolved,
    agent:r.agent,agentOrg:r.agentOrg,model:r.model,modelOrg:r.modelOrg,effort:r.effort,configuration:r.configuration,
    checked:r.checked,sourceUrl:r.sourceUrl};
}
export function searchSubmissionReferences(query: string): { total: number; choices: {id:string;label:string}[] } {
  const id = query.trim(), exact = publishedRunById.get(id);
  if (exact) return {total:1,choices:[{id,label:exact.run+" · "+datasetFor(exact.split).name+" · "+exact.date+" · "+exact.id}]};
  const words = query.normalize("NFKC").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = runIdentities.filter(({run,split}) => {
    const haystack = [`swe-run:${run.id}`,run.run,split,run.split,run.date,run.agent,run.agentOrg,run.model,run.modelOrg,
      run.effort,run.configuration].filter(Boolean).join(" ").normalize("NFKC").toLowerCase();
    return words.every(w => haystack.includes(w));
  });
  // Limit the chooser, NOT the identity map. A complete ID always matches its own row.
  return {total:rows.length,choices:rows.slice(0,30).map(({run,name})=>({id:`swe-run:${run.id}`,label:name+" · "+run.id}))};
}
