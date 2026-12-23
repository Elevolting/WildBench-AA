import { UNIVERSITY_CARDS, UNIVERSITY_CATEGORY, UNIVERSITY_LABEL } from "./university-entries";
import { CODING_PLAN_CARDS } from "./coding-plan-entries";
import { ADDITIONAL_AGENT_CARDS, type AgentLibraryCategory } from "./agent-library-entries";
import { SWE_BENCH_RUN_CARDS } from "./agent-benchmark-results";
import { PUBLIC_COMBINATION_CARDS } from "./public-combination-observations";
import { assembleObjectCategories, type ModelCategory } from "./catalog-entities";
import { releasePresets } from "./chart-library/release-presets";
import { DOCUMENT_TOOL_CARDS } from "./document-tools-library";
import { LEADERBOARD_PRESETS } from "./leaderboard-presets";
import { HISTORICAL_MODEL_CARDS } from "./historical-model-library";
import { MODEL_RELEASE_HISTORY } from "./model-release-history";
import { OPENROUTER_DIRECTORY } from "./openrouter-directory";
import { OMNIDOC_MODEL_CARDS } from "./omnidoc-library";
import { OFFICIAL_MODEL_LIBRARY, withOfficialModelFacts } from "./official-model-library";
import { OFFICIAL_QWEN_MODELS } from "./official-qwen-models";
import { COMPANY_POSTTRAINED_MODELS, COMPANY_POSTTRAINED_LANGUAGE_MODELS } from "./company-posttrained-models";
import {
  ANIME_MODEL_PRESETS,
  ENTERTAINMENT_MODEL_PRESETS,
  IMAGE_MODEL_PRESETS,
  WAI_MODEL_PRESETS,
  type ModelIdentity,
  type ModelPreset,
} from "./model-preset-entries";
import { AGENT_PROJECT_CARDS, DOCUMENT_MODEL_CARDS, LANGUAGE_MODEL_CARDS, VIDEO_MODEL_CARDS } from "./published-model-details";

import { astraComparison } from "./ranking-snapshot-data";
import { isAstra63Family, modelReasoningOptions, splitModelLabel } from "./model-label";

// Expose only the six observed Astra 6.3 entries, not fabricated variants or
// an asserted API catalog. Their IDs and provenance come from the dated source.
const datedAstraCards: ModelPreset[] = astraComparison.models.flatMap(row => {
  const label = splitModelLabel(row.name);
  const source = row.originalMeasurement;
  return row.provider === "OpenAI" && isAstra63Family(label.name) && row.rowId && source?.sourceUrl &&
    modelReasoningOptions(label.name).includes(label.effort.toLowerCase()) ? [{
      id: row.rowId, name: row.name, provider: row.provider,
      note: "AA · 2026-12-16 选取",
      details: {
        sourceKind: "reference", sourceUrl: source.sourceUrl,
        facts: [
          { label: "Intelligence Index", value: String(row.score) },
          { label: "快照选取日期", value: "2026-12-16" },
          { label: "评测出处", value: source.source },
        ],
      },
    }] : [];
});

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

const existingHarnessIds: ReadonlySet<string> = new Set(["Anthropic:Claude Code", "OpenAI:Codex"]);

function agentLibraryCards(category: AgentLibraryCategory): readonly ModelPreset[] {
  return ADDITIONAL_AGENT_CARDS.filter(card => card.category === category);
}

const sweBenchConfigurationNames: ReadonlySet<string> = new Set([
  "Sonar Foundation Agent + Claude 4.5 Opus",
  "TRAE + Doubao-Seed-Code",
  "live-SWE-agent + Gemini 3 Pro Preview (2025-11-18)",
  "EPAM AI/Run Developer Agent v20250719 + Claude 4 Sonnet",
  "Sonar Foundation Agent + Claude 4.5 Sonnet",
  "Prometheus-v1.2.1 + GPT-5",
  "Tools + Claude 4 Opus (2025-05-22)",
  "Lingxi v1.5 x Kimi K2",
]);

function configurationPreset({ name, provider }: ModelIdentity, runner: string, setup: string): ModelPreset {
  return {
    id: `${provider}:${name}`,
    name,
    provider,
    note: "评测记录 · 运行配置",
    keywords: `${runner} Harness 运行工具 模型 推理档位 配置`,
    details: {
      version: runner,
      purpose: "记录参加评测的工具与模型组合",
      description: `运行工具：${runner}。评测记录的模型及选项：${setup}。`,
    },
  };
}

function codingConfigurations(): ModelPreset[] {
  const template = releasePresets.find(item => item.id === "release-coding-agent-products");
  if (!template || !("measures" in template.spec)) return [];
  return template.spec.rows.map(row => configurationPreset(row, row.group, row.name.slice(row.group.length + " - ".length)));
}

const sweBenchModels = leaderboardModels(["swebench-verified"]);
const sweBenchConfigurations = sweBenchModels
  .filter(({ name }) => sweBenchConfigurationNames.has(name))
  .map(model => {
    const [runner, setup] = model.name.split(/ (?:\+|x) /, 2);
    return configurationPreset(model, runner, setup);
  });

export const MODEL_CATEGORIES = assembleObjectCategories([
  {
    id: "language",
    label: "语言与多模态模型",
    models: modelNames([
      ...datedAstraCards,
      ...OFFICIAL_QWEN_MODELS,
      ...COMPANY_POSTTRAINED_LANGUAGE_MODELS,
      ...withOfficialModelFacts(LANGUAGE_MODEL_CARDS, OFFICIAL_MODEL_LIBRARY.language),
      ...sweBenchModels.filter(({ name }) => !sweBenchConfigurationNames.has(name)),
      ...leaderboardModels([
        "aa-time-per-task-202611", "aa-index-vs-tokens-202611", "lmarena-text", "lmarena-webdev", "lmarena-vision",
        "aa-speed-providers", "livebench-2", "openrouter-weekly",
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
  { id: "coding-model", label: "编程模型", models: modelNames([...COMPANY_POSTTRAINED_MODELS, ...agentLibraryCards("coding-model")]) },
  {
    id: "image",
    label: "图像生成模型",
    models: modelNames([
      ...withOfficialModelFacts(IMAGE_MODEL_PRESETS, OFFICIAL_MODEL_LIBRARY.image),
      ...modelNames([
        ...leaderboardModels(["aa-image-t2i", "lmarena-image"]),
        ...matrixModels(["release-creative-generation", "release-lmarena-creative-elo"]),
      ]),
    ]),
  },
  {
    id: "anime",
    label: "二次元图像模型",
    models: modelNames([
      ...withOfficialModelFacts(ANIME_MODEL_PRESETS, OFFICIAL_MODEL_LIBRARY.anime),
      ...WAI_MODEL_PRESETS,
      ...modelNames(leaderboardModels(["anime-nibbles-vs-novelai5"]).filter(({ name }) =>
        ["MOSS Anime", "Nibbles EP10", "Noob2"].includes(name)
      )).map((model) => ({ ...model, note: "对比模板名称" })),
    ]),
  },
  {
    id: "video",
    label: "视频生成模型",
    models: modelNames([...withOfficialModelFacts(VIDEO_MODEL_CARDS, OFFICIAL_MODEL_LIBRARY.video), ...leaderboardModels(["lmarena-video"])]),
  },
  {
    id: "speech",
    label: "音频与语音模型",
    models: modelNames([...OFFICIAL_MODEL_LIBRARY.speech, ...leaderboardModels(["aa-speech-tts", "asr-accuracy"])]),
  },
  { id: "document", label: "文档与 OCR 模型", models: modelNames(withOfficialModelFacts(DOCUMENT_MODEL_CARDS, OFFICIAL_MODEL_LIBRARY.document)) },
  { id: "embedding", label: "向量与重排模型", models: modelNames(OFFICIAL_MODEL_LIBRARY.embedding) },
  { id: "structured", label: "结构化决策模型", models: [] },
  {
    id: "agent",
    label: "Agent 产品",
    models: modelNames([...AGENT_PROJECT_CARDS.filter(({ id }) => !existingHarnessIds.has(id)), ...agentLibraryCards("agent")]),
  },
  {
    id: "harness",
    label: "CLI 与 Harness",
    models: modelNames([
      ...AGENT_PROJECT_CARDS.filter(({ id }) => existingHarnessIds.has(id)),
      ...agentLibraryCards("harness"),
      { id: "Cognition:Devin Fusion CLI", name: "Devin Fusion CLI", provider: "Cognition",
        keywords: "Devin Fusion Fusion in Devin CLI 多模型 Harness",
        note: "Devin CLI 的 Fusion 多模型运行模式（非普通 Devin CLI 的同义词）",
        timelineDate: { value: "2026-09-11", kind: "release" },
        details: {
          sourceKind: "first-party", sourceUrl: "https://cognition.com/blog/local-fusion",
          purpose: "CLI/Desktop 中的多模型协作 Harness",
          description: "Fusion 支持主模型负责规划与审查、协作模型负责执行。成员、角色及运行设置仍须按实际配置登记；产品公告日期不是测次或构建版本。",
          facts: [
            { label: "发布事件", value: "2026-09-11（Fusion 引入 CLI/Desktop）" },
            { label: "来源核验", value: "2026-12-23 UTC" },
            { label: "运行版本 / 端点 / 推理档位", value: "本卡未核实，按实际运行填写；不预填" },
            { label: "公开聚合参考（非单次运行）", value: "AA Coding Agent Index v2.1：Claude Opus 5.5 Max + GPT-6 Luna High；页面展示指数 58、8.75 USD/任务、54.9 分钟/任务" },
            { label: "历史保护", value: "公开聚合不等于所选测次；原 11/30 对比模板及已保存作品不自动更新，不据此填写新分数" },
          ],
          relatedSources: [
            { label: "Cognition 产品说明", url: "https://devin.ai/cli" },
            { label: "AA 具名组合公开评测", url: "https://artificialanalysis.ai/agents/coding-agents/devin-fusion-cli" },
            { label: "AA Coding Agent Index 方法与榜单", url: "https://artificialanalysis.ai/agents/coding-agents" },
          ],
        },
      },
    ]),
  },
  { id: "agent-sdk", label: "Agent SDK", models: modelNames(agentLibraryCards("agent-sdk")) },
  { id: "agent-platform", label: "Agent IDE 与平台", models: modelNames(agentLibraryCards("agent-platform")) },
  { id: "coding-plans", label: "订阅与 Coding Plan 渠道", models: modelNames(CODING_PLAN_CARDS) },
  { id: "document-tools", label: "文档解析工具", models: modelNames(DOCUMENT_TOOL_CARDS) },
  { id: "entertainment", label: "娱乐整活", models: ENTERTAINMENT_MODEL_PRESETS },
  { id: UNIVERSITY_CATEGORY, label: UNIVERSITY_LABEL, models: UNIVERSITY_CARDS },
]);

export const RECORD_CATEGORIES: readonly ModelCategory[] = [
  { id: "release-history", label: "模型发布与版本记录", models: MODEL_RELEASE_HISTORY },
  { id: "swe-runs", label: "软件工程评测记录", models: SWE_BENCH_RUN_CARDS },
  { id: "agent-config", label: "Agent 评测运行配置", models: modelNames([...codingConfigurations(), ...sweBenchConfigurations]) },
  { id: "public-combination", label: "公开组合聚合参考", models: PUBLIC_COMBINATION_CARDS },
  { id: "omnidoc", label: "文档解析评测记录", models: OMNIDOC_MODEL_CARDS },
  { id: "historical", label: "开放权重模型历史评测", models: HISTORICAL_MODEL_CARDS },
  { id: "openrouter", label: "API 端点", models: OPENROUTER_DIRECTORY },
];
