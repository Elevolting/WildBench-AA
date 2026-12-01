import { releasePresets } from "./chart-library/release-presets";
import { LEADERBOARD_PRESETS } from "./leaderboard-presets";
import {
  ANIME_MODEL_PRESETS,
  ENTERTAINMENT_MODEL_PRESETS,
  IMAGE_MODEL_PRESETS,
  WAI_MODEL_PRESETS,
  type ModelIdentity,
  type ModelPreset,
} from "./model-preset-entries";
import { AGENT_PROJECT_CARDS, DOCUMENT_MODEL_CARDS, LANGUAGE_MODEL_CARDS, VIDEO_MODEL_CARDS } from "./published-model-details";

interface ModelCategory {
  id: string;
  label: string;
  models: readonly ModelPreset[];
}

function leaderboardModels(ids: readonly string[]): ModelIdentity[] {
  return LEADERBOARD_PRESETS.filter(({ id }) => ids.includes(id)).flatMap(({ dataset }) => dataset.models);
}

// Only include presets whose rows are model identities. Other comparisons may list
// benchmarks, hardware, model-and-agent pairs, or cloud services in the same shape.
function matrixModels(ids: readonly string[]): ModelIdentity[] {
  return releasePresets.filter(({ id }) => ids.includes(id)).flatMap(({ spec }) => "measures" in spec ? spec.rows : []);
}

function modelNames(models: readonly (ModelIdentity | ModelPreset)[]): ModelPreset[] {
  const distinct = new Map<string, ModelPreset>();
  for (const model of models) {
    const { name, provider } = model;
    const key = JSON.stringify([provider.trim().toLowerCase(), name.trim().toLowerCase()]);
    if (!distinct.has(key)) distinct.set(key, "id" in model ? model : { id: `${provider}:${name}`, name, provider });
  }
  return [...distinct.values()].sort((left, right) => left.name.localeCompare(right.name, "zh-Hans"));
}

function codingAgents(): ModelPreset[] {
  const template = releasePresets.find(item => item.id === "release-coding-agent-products");
  if (!template || !("measures" in template.spec)) return [];
  return modelNames(template.spec.rows.flatMap(row => [
    { name: row.group, provider: row.provider },
    { name: row.name, provider: row.provider },
  ])).map(model => ({ ...model, note: "排名对比模板条目" }));
}

export const MODEL_CATEGORIES: readonly ModelCategory[] = [
  {
    id: "language",
    label: "语言与多模态",
    models: modelNames([
      ...LANGUAGE_MODEL_CARDS,
      ...leaderboardModels([
        "aa-time-per-task-202611", "aa-index-vs-tokens-202611", "lmarena-text", "lmarena-webdev", "lmarena-vision",
        "aa-speed-providers", "livebench-2", "swebench-verified", "openrouter-weekly",
        "api-throughput", "ttft-latency", "livecodebench", "math-reasoning", "china-flagship", "open-weights",
        "small-models", "long-context", "mmmu-vision",
      ]),
      ...matrixModels([
        "release-reasoning-frontier", "release-agentic-work", "release-pass1-vs-cons", "release-multimodal-understanding",
        "release-open-vs-proprietary", "release-coding-agent", "release-vision-five", "release-china-comparison",
        "release-open-value", "release-api-speed-cost", "release-lmarena-all-arenas", "release-aa-output-tokens-202611",
      ]),
    ]),
  },
  {
    id: "agent",
    label: "Agent 与运行配置",
    models: modelNames([...AGENT_PROJECT_CARDS, ...codingAgents()]),
  },
  { id: "document", label: "文档解析与 OCR", models: DOCUMENT_MODEL_CARDS },
  {
    id: "image",
    label: "图像生成",
    models: modelNames([
      ...IMAGE_MODEL_PRESETS,
      ...modelNames([
        ...leaderboardModels(["aa-image-t2i", "lmarena-image"]),
        ...matrixModels(["release-creative-generation", "release-lmarena-creative-elo"]),
      ]),
    ]),
  },
  {
    id: "video",
    label: "视频生成",
    models: modelNames([...VIDEO_MODEL_CARDS, ...leaderboardModels(["lmarena-video"])]),
  },
  {
    id: "speech",
    label: "语音合成与识别",
    models: modelNames(leaderboardModels(["aa-speech-tts", "asr-accuracy"])),
  },
  {
    id: "anime",
    label: "二次元图像",
    models: modelNames([
      ...ANIME_MODEL_PRESETS,
      ...modelNames(leaderboardModels(["anime-nibbles-vs-novelai5"]).filter(({ name }) =>
        ["MOSS Anime", "Nibbles EP10", "Noob2"].includes(name)
      )).map((model) => ({ ...model, note: "对比模板名称" })),
    ]),
  },
  { id: "wai", label: "WAI 自定义版本位", models: WAI_MODEL_PRESETS },
  { id: "entertainment", label: "娱乐整活", models: ENTERTAINMENT_MODEL_PRESETS },
];
