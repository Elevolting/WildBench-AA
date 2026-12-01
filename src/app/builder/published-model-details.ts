import type { ModelCardDetails, ModelPreset } from "./model-preset-entries";

export function officialModelDetails(version: string, purpose: string, description: string, sourceUrl: string): ModelCardDetails {
  return { version, purpose, description, sourceUrl, sourceKind: "first-party" };
}

export const LANGUAGE_MODEL_CARDS: readonly ModelPreset[] = [
  {
    id: "Qwen:Qwen3-8B", name: "Qwen3-8B", provider: "Qwen", keywords: "通义千问 Qwen 3 8B",
    details: officialModelDetails("Qwen3 · 8B", "多语言对话、推理与工具调用", "同一套权重支持思考与非思考模式。", "https://huggingface.co/Qwen/Qwen3-8B"),
  },
  {
    id: "DeepSeek:DeepSeek-R1", name: "DeepSeek-R1", provider: "DeepSeek", keywords: "深度求索 R1 reasoning",
    details: officialModelDetails("R1 · 671B", "数学、代码和通用推理", "基于 DeepSeek-V3-Base 的混合专家模型，共 671B 参数，每个 Token 激活 37B。", "https://huggingface.co/deepseek-ai/DeepSeek-R1"),
  },
  {
    id: "DeepSeek:DeepSeek-R1-0528", name: "DeepSeek-R1-0528", provider: "DeepSeek", keywords: "深度求索 R1 reasoning",
    details: officialModelDetails("R1 · 0528", "数学、代码和复杂推理", "DeepSeek-R1 的 0528 更新，发布方侧重改进复杂推理。", "https://huggingface.co/deepseek-ai/DeepSeek-R1-0528"),
  },
];

export const DOCUMENT_MODEL_CARDS: readonly ModelPreset[] = [
  {
    id: "Baidu:PaddleOCR-VL", name: "PaddleOCR-VL", provider: "Baidu", keywords: "百度 飞桨 OCR 文档解析 0.9B",
    details: officialModelDetails("初版 · 0.9B", "多语言文档解析与 OCR", "轻量视觉语言模型，可识别页面文字、表格、公式和图表。", "https://huggingface.co/PaddlePaddle/PaddleOCR-VL"),
  },
  {
    id: "Baidu:PaddleOCR-VL-1.5", name: "PaddleOCR-VL-1.5", provider: "Baidu", keywords: "百度 飞桨 OCR 文档解析 0.9B",
    details: officialModelDetails("1.5 · 0.9B", "复杂文档解析与文字定位", "支持拍照和变形文档的多边形区域定位，新增印章识别与文本行定位。", "https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.5"),
  },
];

export const VIDEO_MODEL_CARDS: readonly ModelPreset[] = [
  { id: "Google Flow:Google Flow", name: "Google Flow", provider: "Google Flow", keywords: "Google Flow Veo 视频 电影创作",
    details: officialModelDetails("创作工具", "AI 视频与电影创作", "Google 的 AI 电影创作工具，可使用 Veo 生成视频。", "https://labs.google/fx/tools/flow") },
  { id: "KlingAI:Kling 1.6", name: "Kling 1.6", provider: "KlingAI", keywords: "Kling 1.6 KlingAI 视频生成",
    details: officialModelDetails("Kling 1.6", "视频生成", "KlingAI 发布的视频生成模型。", "https://ir.kuaishou.com/system/files-encrypted/nasdaq_kms/assets/2026/11/19/17-01-24/3Q26%20Kuaishou%20MP_EN_FINAL.pdf") },
  { id: "KlingAI:Kling 2.0", name: "Kling 2.0", provider: "KlingAI", keywords: "Kling 2.0 KlingAI 视频生成",
    details: officialModelDetails("Kling 2.0", "视频生成", "KlingAI 发布的视频生成模型。", "https://ir.kuaishou.com/system/files-encrypted/nasdaq_kms/assets/2026/11/19/17-01-24/3Q26%20Kuaishou%20MP_EN_FINAL.pdf") },
  { id: "KlingAI:Kling 2.1", name: "Kling 2.1", provider: "KlingAI", keywords: "Kling 2.1 KlingAI 视频生成",
    details: officialModelDetails("Kling 2.1", "视频生成", "KlingAI 发布的视频生成模型。", "https://ir.kuaishou.com/system/files-encrypted/nasdaq_kms/assets/2026/11/19/17-01-24/3Q26%20Kuaishou%20MP_EN_FINAL.pdf") },
  { id: "KlingAI:Kling 2.5", name: "Kling 2.5", provider: "KlingAI", keywords: "Kling 2.5 KlingAI 视频生成",
    details: officialModelDetails("Kling 2.5", "视频生成", "KlingAI 发布的视频生成模型。", "https://ir.kuaishou.com/system/files-encrypted/nasdaq_kms/assets/2026/11/19/17-01-24/3Q26%20Kuaishou%20MP_EN_FINAL.pdf") },
  { id: "Vidu:Vidu 2.0", name: "Vidu 2.0", provider: "Vidu", keywords: "Vidu 2.0 Vidu 视频生成",
    details: officialModelDetails("Vidu 2.0", "视频生成", "Vidu 发布的视频生成模型。", "https://platform.vidu.com/docs/pricing") },
  { id: "Vidu:Vidu Q1", name: "Vidu Q1", provider: "Vidu", keywords: "Vidu Q1 Vidu 视频生成",
    details: officialModelDetails("Vidu Q1", "视频生成", "Vidu 发布的视频生成模型。", "https://platform.vidu.com/docs/pricing") },
  { id: "Luma AI:Luma Ray 2", name: "Luma Ray 2", provider: "Luma AI", keywords: "Luma Ray 2 Luma AI 视频生成",
    details: officialModelDetails("Luma Ray 2", "视频生成", "Luma AI 发布的视频生成模型。", "https://lumalabs.ai/ray2") },
  { id: "Pika:Pika 2.1", name: "Pika 2.1", provider: "Pika", keywords: "Pika 2.1 Pika 视频生成",
    details: officialModelDetails("Pika 2.1", "视频生成", "Pika 发布的视频生成模型。", "https://pika.art/faq") },
  { id: "Pika:Pika 2.2", name: "Pika 2.2", provider: "Pika", keywords: "Pika 2.2 Pika 视频生成",
    details: officialModelDetails("Pika 2.2", "视频生成", "Pika 发布的视频生成模型。", "https://pika.art/faq") },
  { id: "PixVerse:PixVerse V4", name: "PixVerse V4", provider: "PixVerse", keywords: "PixVerse V4 PixVerse 视频生成",
    details: officialModelDetails("PixVerse V4", "视频生成", "PixVerse 发布的视频生成模型。", "https://docs.platform.pixverse.ai/pricing-796039m0") },
  { id: "PixVerse:PixVerse V4.5", name: "PixVerse V4.5", provider: "PixVerse", keywords: "PixVerse V4.5 PixVerse 视频生成",
    details: officialModelDetails("PixVerse V4.5", "视频生成", "PixVerse 发布的视频生成模型。", "https://docs.platform.pixverse.ai/pricing-796039m0") },
  { id: "Runway:Gen-3 Alpha", name: "Gen-3 Alpha", provider: "Runway", keywords: "Gen-3 Alpha Runway 视频生成",
    details: officialModelDetails("Gen-3 Alpha", "视频生成", "Runway 发布的视频生成模型。", "https://runwayml.com/assets/runway-education-curriculum-packet-dec-2025.pdf") },
  { id: "Runway:Gen-4 Turbo", name: "Gen-4 Turbo", provider: "Runway", keywords: "Gen-4 Turbo Runway 视频生成",
    details: officialModelDetails("Gen-4 Turbo", "视频生成", "Runway 发布的视频生成模型。", "https://runwayml.com/assets/runway-education-curriculum-packet-dec-2025.pdf") },
  { id: "OpenAI:Sora", name: "Sora", provider: "OpenAI", keywords: "Sora OpenAI 视频生成",
    details: officialModelDetails("Sora", "视频生成", "OpenAI 发布的视频生成模型。", "https://openai.com/index/sora/") },
  { id: "OpenAI:Sora 2", name: "Sora 2", provider: "OpenAI", keywords: "Sora 2 OpenAI 视频生成",
    details: officialModelDetails("Sora 2", "视频生成", "OpenAI 发布的视频生成模型。", "https://openai.com/index/sora-2/") },
  { id: "Google:Veo 2", name: "Veo 2", provider: "Google", keywords: "Veo 2 Google 视频生成",
    details: officialModelDetails("Veo 2", "视频生成", "Google 发布的视频生成模型。", "https://deepmind.google/models/veo/") },
  { id: "Google:Veo 3", name: "Veo 3", provider: "Google", keywords: "Veo 3 Google 视频生成",
    details: officialModelDetails("Veo 3", "视频生成", "Google 发布的视频生成模型。", "https://deepmind.google/models/veo/") },
  { id: "MiniMax:Hailuo 02", name: "Hailuo 02", provider: "MiniMax", keywords: "Hailuo 02 MiniMax 视频生成",
    details: officialModelDetails("Hailuo 02", "视频生成", "MiniMax 发布的视频生成模型。", "https://www.minimax.io/news/minimax-hailuo-02") },
  {
    id: "Wan-AI:Wan2.2-TI2V-5B", name: "Wan2.2-TI2V-5B", provider: "Wan-AI", keywords: "阿里 万相 Wan 2.2 视频 T2V I2V",
    details: officialModelDetails("Wan2.2 · TI2V · 5B", "文生视频与图生视频", "同一模型支持文本与图片两种输入，可生成 720p、24 fps 视频。", "https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B"),
  },
  {
    id: "Lightricks:LTX-Video-0.9.8-dev", name: "LTX-Video 0.9.8 Dev", provider: "Lightricks", keywords: "LTXV 13B 视频 T2V I2V",
    details: {
      ...officialModelDetails("0.9.8 Dev · 13B", "文本或图像条件视频生成", "13B Dev 版本偏重生成质量，发布方同时提供较轻量的蒸馏版本。", "https://huggingface.co/Lightricks/LTX-Video/blob/8984fa25007f376c1a299016d0957a37a2f797bb/ltxv-13b-0.9.8-dev.safetensors"),
      facts: [
        { label: "运行库", value: "Diffusers" },
        { label: "架构 / 管线", value: "LTXPipeline" },
        { label: "权重文件", value: "ltxv-13b-0.9.8-dev.safetensors" },
      ],
    },
  },
];

export const AGENT_PROJECT_CARDS: readonly ModelPreset[] = [
  {
    id: "Anthropic:Claude Code", name: "Claude Code", provider: "Anthropic", keywords: "Anthropic CLI 终端 编程 Agent",
    details: officialModelDetails("项目 · 无固定模型版本", "代码库理解与编程代理", "可从终端、IDE 等入口工作，用于解释代码、修改项目和处理开发任务。", "https://github.com/anthropics/claude-code"),
  },
  {
    id: "OpenAI:Codex", name: "Codex", provider: "OpenAI", keywords: "OpenAI Codex CLI 终端 编程 Agent",
    details: officialModelDetails("CLI 项目 · 无固定模型版本", "终端编程代理", "此来源对应 OpenAI 的 Codex CLI 项目，适合查阅终端工具的发布说明。", "https://github.com/openai/codex"),
  },
  {
    id: "OpenHands:OpenHands", name: "OpenHands", provider: "OpenHands", keywords: "编程 Agent SDK 软件工程",
    details: officialModelDetails("项目 · 无固定模型版本", "开发代理与软件工程自动化", "项目提供编程代理 SDK 和多种交互入口，可用于仓库级开发任务。", "https://github.com/OpenHands/OpenHands"),
  },
  {
    id: "Aider:Aider", name: "Aider", provider: "Aider", keywords: "终端 配对编程 CLI",
    details: officialModelDetails("项目 · 无固定模型版本", "终端配对编程", "在现有代码库中使用对话修改文件，可连接不同的语言模型。", "https://github.com/Aider-AI/aider"),
  },
];
