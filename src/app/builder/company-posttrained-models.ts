import type { ModelLineageBase } from "./model-lineage-types";
import { splitModelLabel } from "./model-label";
import type { ModelIdentity, ModelPreset } from "./model-preset-entries";

interface CorporatePostTraining {
  model: ModelPreset;
  base: Omit<ModelLineageBase, "sourceUrl">;
  aliases?: readonly string[];
}

const kimiK3 = {
  repo: "moonshotai/Kimi-K3",
  publisher: "Moonshot AI",
  modelUrl: "https://huggingface.co/moonshotai/Kimi-K3",
};
const kimiK27 = {
  repo: "moonshotai/Kimi-K2.7-Code",
  publisher: "Moonshot AI",
  modelUrl: "https://huggingface.co/moonshotai/Kimi-K2.7-Code",
};
const inklingSmall = {
  repo: "thinkingmachines/Inkling-Small",
  publisher: "Thinking Machines",
  modelUrl: "https://thinkingmachines.ai/news/inkling-small/",
};
const deepSeekFlash = {
  repo: "deepseek-ai/DeepSeek-V4.1-Flash",
  publisher: "DeepSeek",
  modelUrl: "https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash",
};

const codingPostTrains: readonly CorporatePostTraining[] = [
  {
    model: {
      id: "Cognition:SWE-2", name: "SWE-2", provider: "Cognition",
      keywords: "SWE2 Devin Kimi K3 月之暗面 企业后训练 RL 强化学习",
      timelineDate: { value: "2026-09-10", kind: "release" },
      details: {
        version: "SWE-2",
        purpose: "长程软件工程与代码代理工作流",
        description: "Cognition 在月之暗面的 Kimi K3 上继续开展强化学习。在一次训练中为不同推理档位设置各自的成本惩罚，联合优化分数与生成成本。",
        sourceKind: "first-party",
        sourceUrl: "https://cognition.com/blog/swe-2",
        relatedSources: [
          { label: "Kimi K3 技术报告", url: "https://arxiv.org/abs/2607.24653" },
          { label: "Cognition 参数对比", url: "https://cognition.com/blog/swe-2-flash" },
        ],
        facts: [
          { label: "基座模型", value: "Moonshot AI · Kimi K3" },
          { label: "参数规模", value: "2.8T 总参数 · 104B 激活参数" },
          { label: "推理设置", value: "发布评测展示 medium、high、max 档位" },
          { label: "首发入口", value: "Devin Desktop、Devin CLI，随后向 Devin Web 和 Fusion 开放" },
        ],
      },
    },
    base: kimiK3,
  },
  {
    model: {
      id: "Cognition:SWE-2.1", name: "SWE-2.1", provider: "Cognition",
      keywords: "SWE 2.1 SWE-2.1 Ultrafast Cerebras Devin Kimi K3 月之暗面 企业后训练 RL",
      timelineDate: { value: "2026-11-24", kind: "release" },
      details: {
        version: "SWE-2.1",
        purpose: "长程软件工程与多步骤代理工作流",
        description: "Cognition 在 Kimi K3 上采用纯强化学习，扩大了训练任务范围并改进长度控制。Ultrafast 是 Cerebras 提供的同模型高速推理配置。",
        sourceKind: "first-party",
        sourceUrl: "https://cognition.com/blog/swe-2-1",
        relatedSources: [{ label: "Kimi K3 官方模型卡", url: kimiK3.modelUrl }],
        facts: [
          { label: "基座模型", value: "Moonshot AI · Kimi K3" },
          { label: "基座参数", value: "2.8T 总参数 · 104B 激活参数" },
          { label: "ProgramBench 运行配置", value: "Devin CLI，250k token 上下文，最多 3 次压缩，累计 1M token" },
          { label: "服务配置", value: "Cerebras Ultrafast · 同模型，官方发布称约 10 倍推理速度" },
        ],
      },
    },
    base: kimiK3,
    aliases: ["SWE-2.1 Ultrafast"],
  },
  {
    model: {
      id: "Cognition:SWE-2 Flash", name: "SWE-2 Flash", provider: "Cognition",
      keywords: "SWE2 Flash Devin Inkling Small Thinking Machines 企业后训练 中期训练 RL",
      timelineDate: { value: "2026-11-04", kind: "release" },
      details: {
        version: "SWE-2 Flash",
        purpose: "低延迟软件工程代理",
        description: "Cognition 从 Thinking Machines Lab 的 Inkling-Small 开始，加入中期训练，再进行强化学习。",
        sourceKind: "first-party",
        sourceUrl: "https://cognition.com/blog/swe-2-flash",
        relatedSources: [{ label: "Inkling-Small 官方模型卡", url: "https://huggingface.co/thinkingmachines/Inkling-Small" }],
        facts: [
          { label: "基座模型", value: "Thinking Machines Lab · Inkling-Small" },
          { label: "参数规模", value: "276B 总参数 · 12B 激活参数" },
          { label: "首发入口", value: "Devin Desktop、Devin CLI" },
        ],
      },
    },
    base: inklingSmall,
  },
  {
    model: {
      id: "Cognition:SWE-1.7", name: "SWE-1.7", provider: "Cognition",
      keywords: "SWE 1.7 Devin Kimi K2.7 Code 月之暗面 企业后训练 RL",
      timelineDate: { value: "2026-07-08", kind: "release" },
      details: {
        version: "SWE-1.7",
        purpose: "长程异步软件工程任务",
        description: "Cognition 在 Kimi K2.7 Code 上继续开展强化学习，针对跨文件代码修改和更长的异步任务优化。",
        sourceKind: "first-party",
        sourceUrl: "https://cognition.com/blog/swe-1-7",
        relatedSources: [{ label: "Kimi K2.7 Code 官方模型卡", url: kimiK27.modelUrl }],
        facts: [
          { label: "基座模型", value: "Moonshot AI · Kimi K2.7 Code" },
          { label: "首发入口", value: "Devin Web、Desktop、CLI；Cerebras 推理，官方发布标称约 1,000 token/s" },
        ],
      },
    },
    base: kimiK27,
  },
  {
    model: {
      id: "api-model:particle-ai/particle-1", name: "Particle-1", provider: "Particle AI",
      keywords: "Particle 1 DeepSeek V4.1 Flash 企业后训练 RL Token 效率",
      timelineDate: { value: "2026-10-28", kind: "release" },
      details: {
        version: "Particle-1",
        purpose: "面向软件工程代理的低 token 消耗推理",
        description: "Particle AI 从 DeepSeek V4.1 Flash 开始，在自建强化学习环境中优化完成任务所需的 token 数量。",
        sourceKind: "first-party",
        sourceUrl: "https://particle.ai/blog/introducing-particle-1",
        relatedSources: [{ label: "Particle 官方模型与调用配置", url: "https://particle.ai/pricing" }],
        facts: [
          { label: "基座模型", value: "DeepSeek V4.1 Flash · 发布文未注明具体日期修订版" },
          { label: "服务配置", value: "Particle API 模型 ID particle-1 · 1M token 上下文" },
        ],
      },
    },
    base: deepSeekFlash,
  },
];

const earlierCognitionModels: readonly ModelPreset[] = [
  {
    id: "Cognition:SWE-1.5", name: "SWE-1.5", provider: "Cognition",
    keywords: "SWE 1.5 Windsurf 企业后训练",
    timelineDate: { value: "2025-10-29", kind: "release" },
    details: {
      version: "SWE-1.5",
      purpose: "低延迟软件工程代理",
      description: "Cognition 在一个开放模型上开展后训练，并与 Cerebras 合作优化推理。发布资料披露参数为数千亿量级。",
      sourceKind: "first-party",
      sourceUrl: "https://cognition.com/blog/swe-1-5",
      facts: [{ label: "基座模型", value: "Cognition 发布文未披露名称" }],
    },
  },
  {
    id: "Cognition:SWE-1.6", name: "SWE-1.6", provider: "Cognition",
    keywords: "SWE 1.6 SWE-1.6 Fast Windsurf 企业后训练",
    timelineDate: { value: "2026-04-07", kind: "release" },
    details: {
      version: "SWE-1.6",
      purpose: "软件工程代理与交互体验优化",
      description: "Cognition 从与 SWE-1.5 相同的预训练模型重新开展后训练。SWE-1.6 Fast 是 Cerebras 提供的高速服务配置。",
      sourceKind: "first-party",
      sourceUrl: "https://cognition.com/blog/swe-1-6",
      facts: [
        { label: "基座模型", value: "与 SWE-1.5 相同，Cognition 发布文未披露名称" },
        { label: "首发入口", value: "Windsurf；Fast 版标称 950 token/s" },
      ],
    },
  },
];

const languagePostTrains: readonly CorporatePostTraining[] = [
  {
    model: {
      id: "NVIDIA:Llama-3.3-Nemotron-Super-49B-v1", name: "Llama-3.3-Nemotron-Super-49B-v1", provider: "NVIDIA",
      keywords: "Llama Nemotron Super 49B Meta NAS SFT RL 企业后训练",
      timelineDate: { value: "2025-03-18", kind: "release" },
      details: {
        version: "Llama-3_3-Nemotron-Super-49B-v1",
        purpose: "通用推理、检索增强生成与工具调用",
        description: "NVIDIA 以 Meta Llama 3.3 70B Instruct 为参考模型，经神经架构搜索调整结构，再执行多阶段后训练。",
        sourceKind: "first-party",
        sourceUrl: "https://huggingface.co/nvidia/Llama-3_3-Nemotron-Super-49B-v1",
        facts: [
          { label: "基座模型", value: "Meta · Llama 3.3 70B Instruct" },
          { label: "参数和上下文", value: "49B 参数 · 128K token" },
        ],
      },
    },
    base: { repo: "meta-llama/Llama-3.3-70B-Instruct", publisher: "Meta", modelUrl: "https://huggingface.co/meta-llama/Llama-3.3-70B-Instruct" },
  },
  {
    model: {
      id: "NVIDIA:Llama-3.1-Nemotron-Ultra-253B-v1", name: "Llama-3.1-Nemotron-Ultra-253B-v1", provider: "NVIDIA",
      keywords: "Llama Nemotron Ultra 253B Meta NAS SFT GRPO RL 企业后训练",
      timelineDate: { value: "2025-04-07", kind: "release" },
      details: {
        version: "Llama-3_1-Nemotron-Ultra-253B-v1",
        purpose: "通用推理、代码能力和工具调用",
        description: "NVIDIA 从 Meta Llama 3.1 405B Instruct 派生该模型，采用神经架构搜索压缩结构，再进行监督微调和多阶段强化学习。",
        sourceKind: "first-party",
        sourceUrl: "https://huggingface.co/nvidia/Llama-3_1-Nemotron-Ultra-253B-v1",
        facts: [
          { label: "基座模型", value: "Meta · Llama 3.1 405B Instruct" },
          { label: "参数和上下文", value: "253B 参数 · 128K token" },
        ],
      },
    },
    base: { repo: "meta-llama/Llama-3.1-405B-Instruct", publisher: "Meta", modelUrl: "https://huggingface.co/meta-llama/Llama-3.1-405B-Instruct" },
  },
];

export const COMPANY_POSTTRAINED_MODELS: readonly ModelPreset[] = [
  ...codingPostTrains.map(({ model }) => model),
  ...earlierCognitionModels,
];
export const COMPANY_POSTTRAINED_LANGUAGE_MODELS: readonly ModelPreset[] = languagePostTrains.map(({ model }) => model);

function lineageKey(provider: string, name: string): string {
  return `${provider.trim().toLowerCase()}:${name.trim().toLowerCase().replace(/[\s_-]+/g, "")}`;
}

const lineageByModel = new Map([...codingPostTrains, ...languagePostTrains].flatMap(({ model, base, aliases }) => {
  const sourceUrl = model.details?.sourceUrl;
  if (!sourceUrl) throw new Error(`Missing first-party post-training source for ${model.id}`);
  const lineage = { ...base, sourceUrl };
  return [model.name, ...aliases ?? []].map(name => [lineageKey(model.provider, name), lineage] as const);
}));

const deepSeekDistillBases = new Map<string, Omit<ModelLineageBase, "sourceUrl">>(([
  ["DeepSeek-R1-Distill-Qwen-1.5B", { repo: "Qwen/Qwen2.5-Math-1.5B", publisher: "Qwen", modelUrl: "https://huggingface.co/Qwen/Qwen2.5-Math-1.5B" }],
  ["DeepSeek-R1-Distill-Qwen-7B", { repo: "Qwen/Qwen2.5-Math-7B", publisher: "Qwen", modelUrl: "https://huggingface.co/Qwen/Qwen2.5-Math-7B" }],
  ["DeepSeek-R1-Distill-Qwen-14B", { repo: "Qwen/Qwen2.5-14B", publisher: "Qwen", modelUrl: "https://huggingface.co/Qwen/Qwen2.5-14B" }],
  ["DeepSeek-R1-Distill-Qwen-32B", { repo: "Qwen/Qwen2.5-32B", publisher: "Qwen", modelUrl: "https://huggingface.co/Qwen/Qwen2.5-32B" }],
  ["DeepSeek-R1-Distill-Llama-8B", { repo: "meta-llama/Llama-3.1-8B", publisher: "Meta", modelUrl: "https://huggingface.co/meta-llama/Llama-3.1-8B" }],
  ["DeepSeek-R1-Distill-Llama-70B", { repo: "meta-llama/Llama-3.3-70B-Instruct", publisher: "Meta", modelUrl: "https://huggingface.co/meta-llama/Llama-3.3-70B-Instruct" }],
] as const).map(([name, base]) => [lineageKey("DeepSeek", name), base] as const));

export function companyPosttrainedLineage(model: ModelIdentity): readonly ModelLineageBase[] {
  if (/^deepseek(?:-ai)?$/i.test(model.provider.trim())) {
    const base = deepSeekDistillBases.get(lineageKey("DeepSeek", splitModelLabel(model.name).name));
    if (base) return [{ ...base, sourceUrl: "https://huggingface.co/deepseek-ai/DeepSeek-R1" }];
  }
  const lineage = lineageByModel.get(lineageKey(model.provider, model.name))
    ?? lineageByModel.get(lineageKey(model.provider, splitModelLabel(model.name).name));
  return lineage ? [lineage] : [];
}
