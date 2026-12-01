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

function directoryCard(row: DirectoryRow): ModelPreset {
  const namespace = row.id.split("/")[0];
  const owner = namespace.replace(/^~/, "");
  const prefix = row.name.indexOf(": ");
  const provider = namespaces[owner] ?? (prefix >= 0 ? row.name.slice(0, prefix) : namespace);
  const name = prefix >= 0 ? row.name.slice(prefix + 2) : row.name;
  const channels = (items: readonly string[]) => items.map(item => modalities[item] ?? item).join("、");
  const facts: DirectoryFact[] = [{ label: "端点 ID", value: row.id }];
  if (row.id.startsWith("~") || owner === "openrouter") facts.push({ label: "目录类型", value: "路由入口" });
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
      version: row.id, purpose: channels(row.input) + " → " + channels(row.output),
      description: "OpenRouter 2026-12-01 公开目录快照。目录登记日期采用平台返回的 created 字段。价格按已核实的计费单位展示，其他费率见端点页面。",
      facts, sourceKind: "reference", sourceUrl: "https://openrouter.ai/" + row.id,
      ...(row.source ? { relatedSources: [{ label: "OpenRouter 专用目录与报价", url: row.source }] } : {}),
    },
  };
}

const indexedDirectory = directoryRows.map(row => ({ row, card: directoryCard(row) }));
export const OPENROUTER_DIRECTORY: readonly ModelPreset[] = indexedDirectory.map(({ card }) => card);

export function relatedOpenRouterEndpoints(model: ModelPreset): readonly ModelPreset[] {
  if (model.id.startsWith("openrouter:")) return [];
  const repo = /^https:\/\/huggingface\.co\/([^/?#]+\/[^/?#]+)/i.exec(model.details?.sourceUrl ?? "")?.[1].toLowerCase();
  const names = [model.name, model.details?.version].filter((value): value is string => Boolean(value))
    .map(value => value.toLowerCase().replaceAll(" ", "-"));
  const publisher = model.provider.toLowerCase();
  return indexedDirectory.filter(({ card, row }) => {
    if (repo && row.hf?.toLowerCase() === repo) return true;
    if (card.provider.toLowerCase() !== publisher) return false;
    return names.includes(row.id.split("/")[1]) || card.name.toLowerCase() === model.name.toLowerCase();
  }).map(({ card }) => card);
}
