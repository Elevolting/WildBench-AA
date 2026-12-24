import directory from "./openrouter-directory-data.json";
import supplemental from "./openrouter-supplemental-data.json";
import type { ModelPreset } from "./model-preset-entries";

const namespaces: Readonly<Record<string, string>> = {
  openai: "OpenAI", anthropic: "Anthropic", google: "Google", deepseek: "DeepSeek", qwen: "Qwen",
  "z-ai": "Z AI", "meta-llama": "Meta", meta: "Meta", mistralai: "Mistral", minimax: "MiniMax",
  "x-ai": "xAI", moonshotai: "Moonshot AI", "ibm-granite": "IBM", microsoft: "Microsoft AI",
  bytedance: "ByteDance Seed", "bytedance-seed": "ByteDance Seed", nvidia: "NVIDIA",
  stepfun: "StepFun", thinkingmachines: "Thinking Machines", openrouter: "OpenRouter",
  inclusionai: "InclusionAI", mongodb: "MongoDB", cohere: "Cohere", baai: "BAAI",
};
const modalities: Readonly<Record<string, string>> = {
  text: "文本", image: "图像", audio: "音频", embeddings: "向量", video: "视频", file: "文件",
  speech: "语音合成", transcription: "语音转写", decisions: "结构化决策", rerank: "重排",
};

const endpointSuffix = /:(?:free|batch|nitro|floor|online|thinking)$/i;
const distributionLabel = /(?:\s+\((?:free|batch|nitro|floor|online|thinking)\))+$/i;

// These separately named endpoints are documented modes or tiers of a specific model.
const endpointModelIds = new Map([
  ["fish-audio/s2.1-pro-free", "fish-audio/s2.1-pro"],
  ["meta/muse-spark-1.3-contributor", "meta/muse-spark-1.3"],
  ["meta/muse-spark-1.2-contributor", "meta/muse-spark-1.2"],
  ["mistralai/voxtral-small-24b-2507-stt", "mistralai/voxtral-small-24b-2507"],
  ["openai/gpt-6-luna-decisions", "openai/gpt-6-luna"],
  ["upstage/solar-pro-4-contributor", "upstage/solar-pro4"],
]);

const modelPublishers: Readonly<Record<string, string>> = {
  mongodb: "Voyage AI", baseten: "Baseten", bytedance: "ByteDance Seed",
  "bytedance-seed": "ByteDance Seed",
};

// These product entries describe routing or orchestration rather than one trained model.
const recordOnlyIds = new Set([
  "typesafe/jev-router", "aion-labs/aion-3.5", "aion-labs/aion-3.5-mini",
  "aion-labs/aion-3.0", "aion-labs/aion-3.0-mini",
  "perplexity/sonar-pro-search", "perplexity/sonar-deep-research",
  "parallel/decisions-fast", "scaledown/toolcall",
]);

interface DirectoryFact {
  label: string;
  value: string;
}

interface DirectoryRow {
  id: string;
  name: string;
  kind: string;
  context: number | null;
  input: readonly string[];
  output: readonly string[];
  parameters: readonly string[];
  registered?: string;
  canonical?: string;
  routes?: readonly string[];
  pricingFacts?: readonly DirectoryFact[];
  extraFacts?: readonly DirectoryFact[];
  source?: string | null;
  rates?: string;
  tiers?: readonly string[];
  maxOutput?: number | null;
  cutoff?: string;
  hf?: string;
}

const existingDetails = new Map(supplemental.existing.map(({ id, ...details }) => [id, details]));
const directoryRows: readonly DirectoryRow[] = [...directory.map(row => ({ ...row, ...existingDetails.get(row.id) })), ...supplemental.entries];

function channelNames(items: readonly string[]): string {
  return items.map(item => modalities[item] ?? item).join("、");
}

function isRouter(id: string): boolean {
  return id.startsWith("~") || id.startsWith("openrouter/") || id.endsWith("-latest") || id.endsWith("-router");
}

function directoryCard(row: DirectoryRow): ModelPreset {
  const namespace = row.id.split("/")[0];
  const owner = namespace.replace(/^~/, "");
  const prefix = row.name.indexOf(": ");
  const provider = namespaces[owner] ?? (prefix >= 0 ? row.name.slice(0, prefix) : namespace);
  const name = prefix >= 0 ? row.name.slice(prefix + 2) : row.name;
  const facts: DirectoryFact[] = [{ label: "端点 ID", value: row.id }];
  if (isRouter(row.id.toLowerCase())) facts.push({ label: "目录类型", value: "路由入口" });
  if (row.canonical && row.canonical !== row.id) facts.push({ label: "目录固定标识", value: row.canonical });
  if (row.context) facts.push({ label: "上下文长度", value: row.context.toLocaleString("en-US") + " tokens" });
  if (row.pricingFacts?.length) facts.push(...row.pricingFacts);
  else if (row.rates) facts.push({ label: "基础费率（USD / 百万 tokens）", value: row.rates });
  if (row.tiers && !row.pricingFacts?.length) facts.push({ label: "分档费率（同单位）", value: row.tiers.join("；") });
  if (row.maxOutput != null) facts.push({ label: "最大输出", value: row.maxOutput.toLocaleString("en-US") + " tokens" });
  if (row.routes?.length) facts.push({ label: "目录列出的调用路径", value: row.routes.join("、") });
  if (row.parameters.length) facts.push({ label: "支持的参数", value: row.parameters.join(", ") });
  if (row.extraFacts) facts.push(...row.extraFacts);
  if (row.cutoff) facts.push({ label: "目录标注的知识截止日期", value: row.cutoff });
  if (row.hf) facts.push({ label: "Hugging Face 仓库", value: row.hf });
  return {
    id: `openrouter:${row.id}`, name, provider, keywords: [row.id, row.hf, row.kind, row.name].filter(Boolean).join(" "),
    ...(row.registered ? { timelineDate: { value: row.registered, kind: "registry" } as const } : {}),
    details: {
      version: row.id, purpose: channelNames(row.input) + " → " + channelNames(row.output),
      description: "OpenRouter 2026-12-01 公开目录快照。目录登记日期采用平台返回的 created 字段。价格按已核实的计费单位展示，其他费率见端点页面。",
      facts, sourceKind: "reference", sourceUrl: "https://openrouter.ai/" + row.id,
      ...(row.source ? { relatedSources: [{ label: "OpenRouter 专用目录与报价", url: row.source }] } : {}),
    },
  };
}

const indexedDirectory = directoryRows.map(row => ({ row, card: directoryCard(row) }));
export const OPENROUTER_DIRECTORY: readonly ModelPreset[] = indexedDirectory.map(({ card }) => card);

type IndexedEndpoint = (typeof indexedDirectory)[number];
type ModelCategory = "language" | "image" | "video" | "speech" | "embedding" | "structured" | "document" | "coding-model";

interface OpenRouterModelGroup {
  model: ModelPreset;
  category: ModelCategory;
  endpoints: readonly ModelPreset[];
  repo?: string;
}

function modelCategory(row: DirectoryRow, name: string): ModelCategory {
  if (row.output.includes("video")) return "video";
  if (row.output.includes("image")) return "image";
  if (row.output.some(output => ["audio", "speech", "transcription"].includes(output))) return "speech";
  if (row.output.some(output => ["embeddings", "rerank"].includes(output))) return "embedding";
  if (row.output.includes("decisions")) return "structured";
  if (/(?:coder|codestral|devstral|codex|codegeex|starcoder|qwen.*-code\b)/i.test(name) || row.id === "particle-ai/particle-1") return "coding-model";
  if (row.input.some(input => input === "file" || input === "image") && (/\b(?:ocr|document|layout)\b/i.test(name) || row.id === "scaledown/extract")) return "document";
  return "language";
}

function groupOpenRouterModels(entries: readonly IndexedEndpoint[]): readonly OpenRouterModelGroup[] {
  const groups = new Map<string, IndexedEndpoint[]>();
  for (const entry of entries) {
    const slug = entry.row.id.toLowerCase().replace(endpointSuffix, "");
    if (isRouter(slug) || recordOnlyIds.has(slug)) continue;
    const modelId = endpointModelIds.get(slug) ?? slug;
    const members = groups.get(modelId);
    if (members) members.push(entry);
    else groups.set(modelId, [entry]);
  }
  return [...groups].map(([modelId, members]) => {
    const base = members.find(({ row }) => row.id.toLowerCase() === modelId) ?? members[0];
    const { row, card } = base;
    const baseName = card.name.replace(distributionLabel, "");
    const name = baseName.endsWith(" Contributor") && endpointModelIds.has(row.id.toLowerCase())
      ? baseName.slice(0, -" Contributor".length) : baseName;
    const namespace = modelId.split("/")[0];
    const provider = modelPublishers[namespace] ?? card.provider;
    const repo = row.hf ?? members.find(member => member.row.hf)?.row.hf;
    const inputs = [...new Set(members.flatMap(member => member.row.input))];
    const outputs = [...new Set(members.flatMap(member => member.row.output))];
    const category = modelId === "mistralai/voxtral-small-24b-2507" ? "speech" : modelCategory(row, name);
    const model: ModelPreset = {
      id: "api-model:" + modelId,
      name,
      provider,
      keywords: [...new Set(members.map(member => member.card.keywords))].filter(Boolean).join(" "),
      details: {
        purpose: channelNames(inputs) + " → " + channelNames(outputs),
        description: "OpenRouter 公开目录中的模型。具体价格、调用参数及登记日期见所关联的 API 端点。",
        sourceKind: "reference",
        sourceUrl: repo ? "https://huggingface.co/" + repo : "https://openrouter.ai/" + row.id,
      },
    };
    return { model, category, endpoints: members.map(member => member.card), ...(repo ? { repo } : {}) };
  });
}

export const openRouterModelGroups = groupOpenRouterModels(indexedDirectory);

export function relatedOpenRouterEndpoints(model: ModelPreset): readonly ModelPreset[] {
  if (model.id.startsWith("openrouter:")) return [];
  const repo = /^https:\/\/huggingface\.co\/([^/?#]+\/[^/?#]+)/i.exec(model.details?.sourceUrl ?? "")?.[1].toLowerCase();
  const names = [model.name, model.details?.version].filter((value): value is string => Boolean(value))
    .map(value => value.toLowerCase().replaceAll(" ", "-"));
  const publisher = model.provider.toLowerCase();
  return openRouterModelGroups.filter(group => {
    if (group.model.id === model.id || (repo && group.repo?.toLowerCase() === repo)) return true;
    if (group.model.provider.toLowerCase() !== publisher) return false;
    return names.includes(group.model.id.split("/")[1]) || group.model.name.toLowerCase() === model.name.toLowerCase();
  }).flatMap(group => group.endpoints);
}
