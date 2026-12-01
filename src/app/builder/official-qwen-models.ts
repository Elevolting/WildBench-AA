import type { ModelPreset } from "./model-preset-entries";

type CheckpointKind = "Base" | "post-trained" | "FP8" | "GPTQ-Int4";
type Checkpoint = readonly [name: string, revision: string, parameters: string, extendedContext: string | null,
  kind: CheckpointKind, visionEncoder: boolean];

// Official Qwen namespace, with fields confirmed against the README at each revision.
const checkpoints: readonly Checkpoint[] = [
  ["Qwen3.5-0.8B", "2fc06364715b967f1860aea9cf38778875588b17", "0.8B", null, "post-trained", true],
  ["Qwen3.5-0.8B-Base", "dc7cdfe2ee4154fa7e30f5b51ca41bfa40174e68", "0.8B", "1,010,000", "Base", true],
  ["Qwen3.5-122B-A10B", "dc4d348443bc740c68e2d77492492c11606384d5", "122B / 10B 激活", "1,010,000", "post-trained", true],
  ["Qwen3.5-122B-A10B-FP8", "a099dee70ccfcd8d5dda56aaa0b60cb8ecadabc9", "122B / 10B 激活", "1,010,000", "FP8", true],
  ["Qwen3.5-122B-A10B-GPTQ-Int4", "30cd92cba9707a9aba09d1e490ed4b66b78e9606", "122B / 10B 激活", "1,010,000", "GPTQ-Int4", true],
  ["Qwen3.5-27B", "81a287ca484a5e71148f5beb7f367bb5286d70f9", "27B", "1,010,000", "post-trained", true],
  ["Qwen3.5-27B-FP8", "97f5941bf617e31c5e237364a8602ce3f03a551a", "27B", "1,010,000", "FP8", true],
  ["Qwen3.5-27B-GPTQ-Int4", "8f0c09f227ae570e79617c6d9172b59df9c16081", "27B", "1,010,000", "GPTQ-Int4", true],
  ["Qwen3.5-2B", "15852e8c16360a2fea060d615a32b45270f8a8fc", "2B", null, "post-trained", true],
  ["Qwen3.5-2B-Base", "b1485b2fa6dfa1287294f269f5fb618e03d52d7c", "2B", "1,010,000", "Base", true],
  ["Qwen3.5-35B-A3B", "2508b2437e382c605eb0fc52b83f5545960f6b4a", "35B / 3B 激活", "1,010,000", "post-trained", true],
  ["Qwen3.5-35B-A3B-Base", "0f0813072d2358973511097385626f21fcb6d422", "35B / 3B 激活", "1,010,000", "Base", true],
  ["Qwen3.5-35B-A3B-FP8", "9d1823d2dee688a6b25e77009dc727688c44936e", "35B / 3B 激活", "1,010,000", "FP8", true],
  ["Qwen3.5-35B-A3B-GPTQ-Int4", "3af5ca2972faf6de1fd6f4efc4d8d319ca751e8b", "35B / 3B 激活", "1,010,000", "GPTQ-Int4", true],
  ["Qwen3.5-397B-A17B", "8472618112abcbd45acbcdc58436aff4233c23f7", "397B / 17B 激活", "1,010,000", "post-trained", true],
  ["Qwen3.5-397B-A17B-FP8", "ea5b4f81096f3901c91dea97f81324302495781d", "397B / 17B 激活", "1,010,000", "FP8", true],
  ["Qwen3.5-397B-A17B-GPTQ-Int4", "df333de344e06b492063d1ca04e2d4ee878f7595", "397B / 17B 激活", "1,010,000", "GPTQ-Int4", true],
  ["Qwen3.5-4B", "851bf6e806efd8d0a36b00ddf55e13ccb7b8cd0a", "4B", "1,010,000", "post-trained", true],
  ["Qwen3.5-4B-Base", "1001bb4d826a52d1f399e183466143f4da7b741b", "4B", "1,010,000", "Base", true],
  ["Qwen3.5-9B", "c202236235762e1c871ad0ccb60c8ee5ba337b9a", "9B", "1,010,000", "post-trained", true],
  ["Qwen3.5-9B-Base", "68c46c4b3498877f3ef123c856ecfde50c39f404", "9B", "1,010,000", "Base", true],
  ["Qwen3.6-27B", "1cda14dd71a3f47115850eb790f416f165da1cb5", "27B", "1,010,000", "post-trained", true],
  ["Qwen3.6-27B-FP8", "a56219b8202864dc6d3e565be5ff1eea01f54cb4", "27B", "1,010,000", "FP8", true],
  ["Qwen3.6-35B-A3B", "345d467b117d1fd5eda9b879a5988de9ae5f47a7", "35B / 3B 激活", "1,010,000", "post-trained", true],
  ["Qwen3.6-35B-A3B-FP8", "c653bba46dfa06e9658dcc0b0dc87fe4685f14a2", "35B / 3B 激活", "1,010,000", "FP8", true],
  ["Qwen3.8-2.4T-A95B", "4f885e51d6bbfee5866446d56d3f96f336c39723", "2.4T / 95B 激活", "1,010,000", "post-trained", false],
  ["Qwen3.8-2.4T-A95B-FP8", "20eb193648df645e73f4572dbf53df50cb4d9fdd", "2.4T / 95B 激活", "1,010,000", "FP8", false],
  ["Qwen3.8-27B", "37561816e66b5b9153b1b64c10968c18c1e6f4a0", "27B", "1,000,000", "post-trained", true],
  ["Qwen3.8-27B-FP8", "c3a462cc3d38cf351f3b26cbd763469eeb74ef81", "27B", "1,000,000", "FP8", true],
  ["Qwen3.8-Flash-Next", "812d96e10a0dd82b69d749e68693698cf6c36daa", "125B 主模型 / 6B 激活，另有 51B N-gram 嵌入和 4B MTP", "1,000,000", "post-trained", true],
  ["Qwen3.8-Flash-Next-FP8", "7fb48d708ca6cd8eeed8f4db0433be18af96984f", "125B 主模型 / 6B 激活，另有 51B N-gram 嵌入和 4B MTP", "1,000,000", "FP8", true],
];

const releaseDates: Readonly<Record<string, string>> = {
  "Qwen3.5-0.8B": "2026-03-02", "Qwen3.5-2B": "2026-03-02", "Qwen3.5-4B": "2026-03-02", "Qwen3.5-9B": "2026-03-02",
  "Qwen3.5-27B": "2026-02-24", "Qwen3.5-35B-A3B": "2026-02-24", "Qwen3.5-122B-A10B": "2026-02-24",
  "Qwen3.5-397B-A17B": "2026-02-16", "Qwen3.6-35B-A3B": "2026-04-16", "Qwen3.6-27B": "2026-04-22",
  "Qwen3.8-2.4T-A95B": "2026-08-12", "Qwen3.8-27B": "2026-08-14", "Qwen3.8-Flash-Next": "2026-08-26",
};
const releaseNews = "https://github.com/QwenLM/Qwen3.8#news";
const flashNextNews = "https://github.com/QwenLM/Qwen3.8-Flash-Next#news";

const stageLabel: Readonly<Record<CheckpointKind, string>> = {
  Base: "预训练基座",
  "post-trained": "官方后训练",
  FP8: "官方后训练 · FP8 权重",
  "GPTQ-Int4": "官方后训练 · GPTQ Int4 权重",
};

function checkpointCard([name, revision, parameters, extendedContext, kind, visionEncoder]: Checkpoint): ModelPreset {
  const stage = stageLabel[kind];
  const date = releaseDates[name];
  const repo = "Qwen/" + name;
  const purpose = kind === "Base" ? "作为继续训练或微调的基础权重" : visionEncoder ? "文本生成与视觉理解" : "文本生成与推理";
  return {
    id: "Qwen:" + name,
    name,
    provider: "Qwen",
    keywords: [repo, "Alibaba 通义千问 开放权重", stage].join(" "),
    ...(date ? { timelineDate: { value: date, kind: "release" } as const } : {}),
    details: {
      version: name,
      purpose,
      description: "Qwen 官方发布的 Transformers 格式权重。参数量按对应模型卡口径记录。",
      facts: [
        { label: "训练阶段与权重版本", value: stage },
        { label: "参数量", value: parameters },
        { label: "原生上下文", value: "262,144 tokens" },
        ...(extendedContext ? [{ label: "模型卡标注的可扩展上下文", value: extendedContext + " tokens" }] : []),
        { label: "官方仓库", value: repo },
        { label: "权重仓库修订", value: revision },
      ],
      sourceKind: "first-party",
      sourceUrl: `https://huggingface.co/${repo}/blob/${revision}/README.md`,
      ...(date ? { relatedSources: [{ label: "Qwen 官方发布记录", url: name === "Qwen3.8-Flash-Next" ? flashNextNews : releaseNews }] } : {}),
    },
  };
}

const modelStudio = "https://www.alibabacloud.com/help/en/model-studio/text-generation-model";
const hostedNames = [
  "Qwen3.5-Plus", "Qwen3.5-Flash",
  "Qwen3.6-Plus", "Qwen3.6-Flash",
  "Qwen3.7-Max", "Qwen3.7-Plus", "Qwen3.7-Flash",
  "Qwen3.8-Max", "Qwen3.8-Flash",
];

function hostedCard(name: string): ModelPreset {
  const version = name.toLowerCase();
  const isMax38 = name === "Qwen3.8-Max";
  return {
    id: "Qwen:" + name,
    name,
    provider: "Qwen",
    keywords: "Alibaba 通义千问 阿里云 百炼 托管",
    ...(isMax38 ? { timelineDate: { value: "2026-08-03", kind: "release" } as const } : {}),
    details: {
      version,
      purpose: "文本生成、视觉理解与工具调用",
      description: isMax38
        ? "Qwen3.8-Max 是以 Qwen3.8-2.4T-A95B 为基础的官方托管型号，提供视觉输入、开关思考和内置工具。"
        : "阿里云百炼文档列出的 Qwen 托管型号，支持思考、函数调用和结构化输出。",
      facts: [
        { label: "官方 API 型号", value: version },
        { label: "托管上下文", value: "1M tokens" },
      ],
      sourceKind: "first-party",
      sourceUrl: modelStudio,
      ...(isMax38 ? { relatedSources: [{ label: "Qwen3.8-Max 发布公告", url: "https://qwen.ai/blog?id=qwen3.8" }] } : {}),
    },
  };
}

export const OFFICIAL_QWEN_MODELS: readonly ModelPreset[] = [
  ...checkpoints.map(checkpointCard),
  ...hostedNames.map(hostedCard),
];
