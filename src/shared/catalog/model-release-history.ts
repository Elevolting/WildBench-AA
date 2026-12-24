import type { ModelPreset } from "./model-preset-entries";

interface ModelRelease {
  date: string;
  provider: string;
  name: string;
  event: string;
  description: string;
  sourceUrl: string;
  artifact?: string;
  scope?: string;
  apiShutdown?: string;
  relatedSources?: readonly { label: string; url: string }[];
}

const OPENAI_API_CHANGELOG = "https://developers.openai.com/api/docs/changelog";
const OPENAI_API_RETIREMENTS = "https://developers.openai.com/api/docs/deprecations";
const OPENAI_CHAT_API_REFERENCE = "https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create";
const ANTHROPIC_API_RETIREMENTS = "https://platform.claude.com/docs/en/about-claude/model-deprecations";
const OPENAI_MODEL_RELEASES = "https://help.openai.com/en/articles/9624314-model-release-notes";
const GPT35_API = "https://openai.com/index/introducing-chatgpt-and-whisper-apis/";
const GPT_FUNCTION_CALLING = "https://openai.com/index/function-calling-and-other-api-updates/";
const GPT_DEVDAY_2023 = "https://openai.com/index/new-models-and-developer-products-announced-at-devday/";
const GPT_API_JAN_2024 = "https://openai.com/index/new-embedding-models-and-api-updates/";
const O1_PREVIEW = "https://openai.com/index/introducing-openai-o1-preview/";
const O3_AND_O4 = "https://openai.com/index/introducing-o3-and-o4-mini/";
const GPT41_RELEASE = "https://openai.com/index/gpt-4-1/";
const GPT_OSS_RELEASE = "https://openai.com/index/introducing-gpt-oss/";
const DEEPSEEK_UPDATES = "https://api-docs.deepseek.com/updates/";
const QWEN_FIRST = "https://github.com/QwenLM/Qwen#performance";

const RELEASES: readonly ModelRelease[] = [
  { date: "2022-11-30", provider: "OpenAI", name: "GPT-3.5 · ChatGPT 研究预览", event: "ChatGPT 公开预览", description: "首版 ChatGPT 由 GPT-3.5 系列模型微调而来，采用对话交互和基于人类反馈的强化学习。", sourceUrl: "https://openai.com/index/chatgpt/", scope: "ChatGPT 产品" },
  { date: "2023-02-24", provider: "Meta", name: "LLaMA", event: "研究模型发布", description: "第一代 LLaMA 发布 7B 至 65B 参数的基础模型，由 Meta 面向研究社区开放。", sourceUrl: "https://ai.meta.com/blog/large-language-model-Llama-meta-ai/" },
  { date: "2023-03-01", provider: "OpenAI", name: "GPT-3.5 Turbo", event: "Chat Completions API 首发", description: "OpenAI 开放与当时 ChatGPT 同系列的 API，并引入由角色与内容组成的消息格式。", sourceUrl: GPT35_API, artifact: "gpt-3.5-turbo", apiShutdown: "2026-10-23" },
  { date: "2023-03-01", provider: "OpenAI", name: "GPT-3.5 Turbo 0301", event: "API 固定快照首发", description: "与 GPT-3.5 Turbo 别名同时公布的首个定版 API 快照。", sourceUrl: GPT35_API, artifact: "gpt-3.5-turbo-0301", apiShutdown: "2024-09-13" },
  { date: "2023-03-14", provider: "OpenAI", name: "GPT-4", event: "ChatGPT Plus 与 API 候补发布", description: "GPT-4 技术报告描述图像与文本输入、文本输出。首发 API 通过候补名单逐步开放。", sourceUrl: "https://openai.com/index/gpt-4-research/", artifact: "gpt-4", apiShutdown: "2026-10-23" },
  { date: "2023-03-14", provider: "Anthropic", name: "Claude", event: "Claude 与 Claude Instant 首发", description: "Anthropic 面向合作伙伴推出 Claude 和面向低延迟任务的 Claude Instant。", sourceUrl: "https://www.anthropic.com/news/introducing-claude" },
  { date: "2023-06-13", provider: "OpenAI", name: "GPT-3.5 Turbo 0613", event: "API 函数调用快照", description: "增加函数调用，模型可根据开发者提供的函数签名生成结构化参数。", sourceUrl: GPT_FUNCTION_CALLING, artifact: "gpt-3.5-turbo-0613", apiShutdown: "2024-09-13" },
  { date: "2023-06-13", provider: "OpenAI", name: "GPT-3.5 Turbo 16K", event: "API 扩展上下文发布", description: "16K 别名对应的上下文容量是原始 GPT-3.5 Turbo 的四倍。", sourceUrl: GPT_FUNCTION_CALLING, artifact: "gpt-3.5-turbo-16k", apiShutdown: "2024-09-13", relatedSources: [{ label: "OpenAI Chat Completions API 型号列表", url: OPENAI_CHAT_API_REFERENCE }] },
  { date: "2023-06-13", provider: "OpenAI", name: "GPT-3.5 Turbo 16K 0613", event: "API 扩展上下文固定快照", description: "同批次推出的 16K 固定快照。", sourceUrl: GPT_FUNCTION_CALLING, artifact: "gpt-3.5-turbo-16k-0613", apiShutdown: "2024-09-13" },
  { date: "2023-06-13", provider: "OpenAI", name: "GPT-4 0613", event: "API 函数调用快照", description: "GPT-4 的 8K 固定快照获得函数调用能力。", sourceUrl: GPT_FUNCTION_CALLING, artifact: "gpt-4-0613", apiShutdown: "2026-10-23" },
  { date: "2023-07-06", provider: "OpenAI", name: "GPT-4 API GA", event: "API 正式开放", description: "OpenAI 宣布向有成功付款记录的 API 开发者开放 GPT-4 8K，随后逐步扩大访问范围。", sourceUrl: "https://openai.com/index/gpt-4-api-general-availability/" },
  { date: "2023-07-06", provider: "OpenAI", name: "GPT-3.5 Turbo Instruct", event: "迁移公告列出模型", description: "OpenAI 在旧模型迁移公告中列出 Instruct。官方模型页将其归为旧版 Completions 模型，接收文本提示。", sourceUrl: "https://openai.com/index/gpt-4-api-general-availability/", artifact: "gpt-3.5-turbo-instruct", scope: "旧版 Completions API · 日期为迁移公告", relatedSources: [{ label: "OpenAI Instruct 模型文档", url: "https://developers.openai.com/api/docs/models/gpt-3.5-turbo-instruct" }] },
  { date: "2023-07-11", provider: "Anthropic", name: "Claude 2", event: "模型与 Claude.ai 公共测试版发布", description: "Claude 2 发布并通过 API 和 Claude.ai 的公共测试版陆续开放。", sourceUrl: "https://www.anthropic.com/news/claude-2", artifact: "claude-2.0", apiShutdown: "2025-07-21" },
  { date: "2023-07-18", provider: "Meta", name: "Llama 2", event: "权重发布", description: "第二代 Llama 含基础模型和对话模型，采用 Llama 2 社区许可证。", sourceUrl: "https://about.fb.com/news/2023/07/llama-2/" },
  { date: "2023-08-03", provider: "Qwen", name: "Qwen-7B", event: "权重发布", description: "通义千问发布 7B 基础和聊天模型，官方仓库记录了版本规格和后续更新。", sourceUrl: QWEN_FIRST, artifact: "Qwen/Qwen-7B" },
  { date: "2023-09-25", provider: "Qwen", name: "Qwen-14B", event: "权重发布", description: "第一代 Qwen 的 14B 权重，官方汇总表列出 8K 最大长度。", sourceUrl: QWEN_FIRST, artifact: "Qwen/Qwen-14B" },
  { date: "2023-11-06", provider: "OpenAI", name: "GPT-3.5 Turbo 1106", event: "DevDay API 快照发布", description: "升级版默认支持 16K 上下文、JSON 模式及并行函数调用。", sourceUrl: GPT_DEVDAY_2023, artifact: "gpt-3.5-turbo-1106", apiShutdown: "2026-09-28" },
  { date: "2023-11-06", provider: "OpenAI", name: "GPT-4 Turbo", event: "DevDay API 预览", description: "首次预览的 GPT-4 Turbo 支持 128K 上下文，发布会还公布对应的视觉预览端点。", sourceUrl: GPT_DEVDAY_2023, artifact: "gpt-4-1106-preview", apiShutdown: "2026-10-23" },
  { date: "2023-11-21", provider: "Anthropic", name: "Claude 2.1", event: "模型发布", description: "新增 200K 上下文，并在 API 提供测试阶段的工具使用能力。", sourceUrl: "https://www.anthropic.com/news/claude-2-1", artifact: "claude-2.1", apiShutdown: "2025-07-21" },
  { date: "2023-11-30", provider: "Qwen", name: "Qwen-72B", event: "权重发布", description: "第一代千问的 72B 模型发布，官方汇总表列出 32K 最大长度。同日发布 1.8B 版本。", sourceUrl: QWEN_FIRST, artifact: "Qwen/Qwen-72B / Qwen/Qwen-1_8B" },
  { date: "2024-01-25", provider: "OpenAI", name: "GPT-4 Turbo 0125 Preview", event: "API 快照发布", description: "更新的 GPT-4 Turbo 预览快照，发布说明强调改进较长代码生成和任务完成行为。", sourceUrl: GPT_API_JAN_2024, artifact: "gpt-4-0125-preview", apiShutdown: "2026-03-26" },
  { date: "2024-02-01", provider: "OpenAI", name: "GPT-3.5 Turbo 0125", event: "API 快照发布", description: "1 月 25 日公告预告 0125，OpenAI API 更新日志记载 2 月 1 日发布。", sourceUrl: OPENAI_API_CHANGELOG, artifact: "gpt-3.5-turbo-0125", apiShutdown: "2026-10-23", relatedSources: [{ label: "OpenAI 1 月 25 日预告", url: GPT_API_JAN_2024 }] },
  { date: "2024-02-04", provider: "Qwen", name: "Qwen1.5", event: "系列发布", description: "开放多档基础及聊天权重，并将上下文长度统一提高到 32,768 tokens。", sourceUrl: "https://qwenlm.github.io/blog/qwen1.5/" },
  { date: "2024-02-15", provider: "Google", name: "Gemini 1.5 Pro", event: "模型发布与长上下文预览", description: "Gemini 1.5 Pro 引入混合专家架构，首发向部分开发者与客户预览 100 万 token 上下文。", sourceUrl: "https://blog.google/innovation-and-ai/products/google-gemini-next-generation-model-february-2024/" },
  { date: "2024-03-04", provider: "Anthropic", name: "Claude 3", event: "系列发布", description: "Claude 3 公布 Opus、Sonnet 和 Haiku 三档。Opus 和 Sonnet 当日开放，Haiku 后续上线。", sourceUrl: "https://www.anthropic.com/news/claude-3-family" },
  { date: "2024-03-13", provider: "Anthropic", name: "Claude 3 Haiku", event: "模型上线", description: "Claude 3 系列低延迟视觉与文本模型通过 Anthropic API 和 Claude Pro 上线。", sourceUrl: "https://www.anthropic.com/news/claude-3-haiku", artifact: "claude-3-haiku-20240307", apiShutdown: "2026-04-20" },
  { date: "2024-04-18", provider: "Meta", name: "Llama 3", event: "权重发布", description: "Meta 发布 8B 与 70B 的预训练和指令版本。", sourceUrl: "https://ai.meta.com/blog/meta-llama-3/" },
  { date: "2024-05-13", provider: "OpenAI", name: "GPT-4o", event: "模型发布", description: "首发预告统一处理文本、视觉与音频。发布当天先在 ChatGPT 和 API 开放文本及视觉能力。", sourceUrl: "https://openai.com/index/hello-gpt-4o/", artifact: "gpt-4o-2024-05-13" },
  { date: "2024-05-14", provider: "Google", name: "Gemini 1.5 Flash", event: "开发者预览", description: "Gemini 1.5 的低延迟、多模态版本，发布时提供 100 万 token 上下文。", sourceUrl: "https://blog.google/innovation-and-ai/products/google-gemini-update-flash-ai-assistant-io-2024/" },
  { date: "2024-06-07", provider: "Qwen", name: "Qwen2", event: "系列发布", description: "开放稠密和混合专家模型，提供基础及指令权重。", sourceUrl: "https://qwenlm.github.io/blog/qwen2/" },
  { date: "2024-06-21", provider: "Anthropic", name: "Claude 3.5 Sonnet", event: "官方发布公告日期", description: "首个 Claude 3.5 模型，增强图表分析、编程和多步骤任务表现。API 快照标识的日期是 6 月 20 日。", sourceUrl: "https://www.anthropic.com/news/claude-3-5-sonnet", artifact: "claude-3-5-sonnet-20240620", apiShutdown: "2025-10-28" },
  { date: "2024-07-18", provider: "OpenAI", name: "GPT-4o mini", event: "模型发布", description: "低成本小型模型，首发 API 支持文本和视觉输入，提供 128K 上下文。", sourceUrl: "https://openai.com/index/gpt-4o-mini-advancing-cost-efficient-intelligence/", artifact: "gpt-4o-mini-2024-07-18", apiShutdown: "2027-01-14" },
  { date: "2024-07-23", provider: "Meta", name: "Llama 3.1", event: "权重发布", description: "更新 8B、70B，并加入 405B。系列支持 128K 上下文和八种发布语言。", sourceUrl: "https://ai.meta.com/blog/meta-llama-3-1/" },
  { date: "2024-09-12", provider: "OpenAI", name: "o1-preview", event: "推理模型预览", description: "OpenAI o 系列的早期推理模型，首发用于 ChatGPT 并对符合条件的 API 用户预览。", sourceUrl: O1_PREVIEW, artifact: "o1-preview", apiShutdown: "2025-07-28" },
  { date: "2024-09-12", provider: "OpenAI", name: "o1-mini", event: "推理模型发布", description: "与 o1-preview 一同发布的轻量推理模型，面向数学、编程等任务。", sourceUrl: O1_PREVIEW, artifact: "o1-mini", scope: "首发渠道历史记录 · API 已退役" },
  { date: "2024-09-19", provider: "Qwen", name: "Qwen2.5", event: "系列发布", description: "同批开放 Qwen2.5 基础与指令家族，并发布 Qwen2.5-Coder 和 Qwen2.5-Math。", sourceUrl: "https://qwenlm.github.io/blog/qwen2.5/" },
  { date: "2024-12-05", provider: "OpenAI", name: "o1", event: "ChatGPT 正式版本发布", description: "OpenAI o1 正式模型随 ChatGPT Pro 公布，后续向 API 开放。这条记录描述 ChatGPT 首发。", sourceUrl: "https://openai.com/index/introducing-chatgpt-pro/", scope: "ChatGPT 产品" },
  { date: "2024-12-11", provider: "Google", name: "Gemini 2.0 Flash", event: "实验版本发布", description: "发布 Gemini 2.0 Flash Experimental，支持多模态输出及原生工具使用。", sourceUrl: "https://blog.google/innovation-and-ai/models-and-research/google-deepmind/google-gemini-ai-update-december-2024/" },
  { date: "2023-09-27", provider: "Mistral", name: "Mistral 7B", event: "权重发布", description: "发布约 7.3B 参数的基础与聊天权重。基础模型采用分组查询注意力和滑动窗口注意力。", sourceUrl: "https://mistral.ai/news/announcing-mistral-7b/", artifact: "mistralai/Mistral-7B-v0.1" },
  { date: "2023-12-11", provider: "Mistral", name: "Mixtral 8x7B", event: "官方发布公告", description: "Mistral 的稀疏混合专家模型，发布基础与指令权重。", sourceUrl: "https://mistral.ai/news/mixtral-of-experts/", artifact: "mistralai/Mixtral-8x7B-v0.1" },
  { date: "2024-12-26", provider: "DeepSeek", name: "DeepSeek-V3", event: "权重与 API 发布", description: "发布 DeepSeek-V3 混合专家模型，API 的 deepseek-chat 在当时升级到 V3。", sourceUrl: DEEPSEEK_UPDATES, artifact: "deepseek-ai/DeepSeek-V3" },
  { date: "2025-01-20", provider: "DeepSeek", name: "DeepSeek-R1", event: "权重与 API 发布", description: "发布 R1、R1-Zero 和蒸馏权重，API 上线 deepseek-reasoner。", sourceUrl: "https://api-docs.deepseek.com/news/news250120", artifact: "deepseek-ai/DeepSeek-R1" },
  { date: "2025-01-31", provider: "OpenAI", name: "o3-mini", event: "推理模型发布", description: "面向数学、编程、科学的轻量 o3 系列模型，首发支持三个推理力度档位。", sourceUrl: "https://openai.com/index/openai-o3-mini/", artifact: "o3-mini-2025-01-31" },
  { date: "2025-02-27", provider: "OpenAI", name: "GPT-4.5", event: "研究预览", description: "GPT-4.5 研究预览强调对话、协作和自然语言交互。", sourceUrl: "https://openai.com/index/introducing-gpt-4-5/", artifact: "gpt-4.5-preview-2025-02-27", apiShutdown: "2025-07-14" },
  { date: "2025-03-25", provider: "Google", name: "Gemini 2.5 Pro", event: "实验版本发布", description: "Gemini 2.5 首次发布，提供 2.5 Pro 实验版并加入思考能力。", sourceUrl: "https://blog.google/innovation-and-ai/models-and-research/google-deepmind/gemini-model-thinking-updates-march-2025/" },
  { date: "2025-04-05", provider: "Meta", name: "Llama 4 Scout", event: "权重发布", description: "Llama 4 原生多模态 MoE 的首发型号，包含 16 位专家、17B 激活参数与最长 1000 万 token 上下文。", sourceUrl: "https://ai.meta.com/blog/llama-4-multimodal-intelligence/", artifact: "meta-llama/Llama-4-Scout-17B-16E-Instruct" },
  { date: "2025-04-05", provider: "Meta", name: "Llama 4 Maverick", event: "权重发布", description: "与 Scout 同日发布的原生多模态模型，包含 128 位专家与 17B 激活参数。", sourceUrl: "https://ai.meta.com/blog/llama-4-multimodal-intelligence/", artifact: "meta-llama/Llama-4-Maverick-17B-128E-Instruct" },
  { date: "2025-04-14", provider: "OpenAI", name: "GPT-4.1", event: "API 首发", description: "GPT-4.1 系列通过 API 首发，模型支持最长 100 万 token 上下文。", sourceUrl: GPT41_RELEASE, artifact: "gpt-4.1-2025-04-14", apiShutdown: "2027-01-14" },
  { date: "2025-04-14", provider: "OpenAI", name: "GPT-4.1 mini", event: "API 首发", description: "同批发布的 4.1 小型模型，沿用系列长上下文。", sourceUrl: GPT41_RELEASE, artifact: "gpt-4.1-mini-2025-04-14", apiShutdown: "2027-01-14" },
  { date: "2025-04-14", provider: "OpenAI", name: "GPT-4.1 nano", event: "API 首发", description: "4.1 家族的低延迟版本，面向分类与自动补全等高频任务。", sourceUrl: GPT41_RELEASE, artifact: "gpt-4.1-nano-2025-04-14", apiShutdown: "2026-10-23" },
  { date: "2025-04-16", provider: "OpenAI", name: "o3", event: "推理模型发布", description: "推出支持视觉推理与 ChatGPT 工具调用的通用推理模型。", sourceUrl: O3_AND_O4, artifact: "o3-2025-04-16" },
  { date: "2025-04-16", provider: "OpenAI", name: "o4-mini", event: "推理模型发布", description: "与 o3 同日发布。小型推理模型面向数学、代码和视觉任务。", sourceUrl: O3_AND_O4, artifact: "o4-mini-2025-04-16", apiShutdown: "2026-10-23" },
  { date: "2025-04-29", provider: "Qwen", name: "Qwen3", event: "系列发布", description: "开放稠密与 MoE 模型，包括 Qwen3-235B-A22B 和 Qwen3-30B-A3B，同权重支持思考和非思考模式。", sourceUrl: "https://qwenlm.github.io/blog/qwen3/" },
  { date: "2025-08-05", provider: "OpenAI", name: "gpt-oss-120b", event: "权重发布", description: "Apache 2.0 的 MoE 推理模型，约 117B 总参数和 5.1B 激活参数，原生 128K 上下文。", sourceUrl: GPT_OSS_RELEASE, artifact: "openai/gpt-oss-120b" },
  { date: "2025-08-05", provider: "OpenAI", name: "gpt-oss-20b", event: "权重发布", description: "面向本地推理的开放权重模型，约 21B 总参数和 3.6B 激活参数，原生 128K 上下文。", sourceUrl: GPT_OSS_RELEASE, artifact: "openai/gpt-oss-20b" },
  { date: "2025-08-07", provider: "OpenAI", name: "GPT-5", event: "ChatGPT 与 API 发布", description: "ChatGPT 首发采用自动路由体验，API 同期发布 GPT-5、mini 和 nano。", sourceUrl: "https://openai.com/index/introducing-gpt-5/", artifact: "gpt-5-2025-08-07" },
  { date: "2025-11-12", provider: "OpenAI", name: "GPT-5.1", event: "ChatGPT 发布", description: "ChatGPT 率先上线 GPT-5.1 Instant 和 Thinking。API 端以独立公告为准。", sourceUrl: "https://openai.com/index/gpt-5-1/", scope: "ChatGPT 产品" },
  { date: "2025-12-11", provider: "OpenAI", name: "GPT-5.2", event: "ChatGPT 与 API 发布", description: "发布 GPT-5.2 Instant、Thinking 与 Pro，面向专业知识工作、开发和长任务。", sourceUrl: "https://openai.com/index/introducing-gpt-5-2/", artifact: "gpt-5.2-2025-12-11" },
  { date: "2026-02-05", provider: "OpenAI", name: "GPT-5.3-Codex", event: "Codex 模型发布", description: "面向代理式开发工作，结合编码、推理与专业知识。", sourceUrl: "https://openai.com/index/introducing-gpt-5-3-codex/", artifact: "gpt-5.3-codex" },
  { date: "2026-03-03", provider: "OpenAI", name: "GPT-5.3 Instant", event: "模型发布", description: "为日常回答、交互风格和网络查询改进的 Instant 分支。", sourceUrl: "https://openai.com/index/gpt-5-3-instant/", artifact: "gpt-5.3-chat-latest" },
  { date: "2026-03-05", provider: "OpenAI", name: "GPT-5.4", event: "ChatGPT、API 与 Codex 发布", description: "面向专业工作与长任务，结合 GPT-5.3-Codex 的部分编码能力，支持电脑操作场景。", sourceUrl: "https://openai.com/index/introducing-gpt-5-4/", artifact: "gpt-5.4-2026-03-05" },
  { date: "2023-12-06", provider: "Google", name: "Gemini 1.0", event: "系列发布公告", description: "Google 公布原生多模态 Gemini 1.0 的 Ultra、Pro 和 Nano。Pro 的开发者 API 于 12 月 13 日开放。", sourceUrl: "https://blog.google/innovation-and-ai/technology/ai/google-gemini-ai/" },
  { date: "2024-09-05", provider: "DeepSeek", name: "DeepSeek-V2.5", event: "API 升级", description: "DeepSeek V2 Chat 与 Coder V2 合并升级，保留原有两个 API 调用名称作为兼容入口。", sourceUrl: `${DEEPSEEK_UPDATES}#date-2024-09-05` },
  { date: "2024-09-25", provider: "Meta", name: "Llama 3.2", event: "权重发布", description: "推出 1B、3B 文本模型以及 11B、90B 视觉模型，包含基础和指令权重。", sourceUrl: "https://ai.meta.com/blog/llama-3-2-connect-2024-vision-edge-mobile-devices/" },
  { date: "2025-02-24", provider: "Anthropic", name: "Claude 3.7 Sonnet", event: "混合推理模型发布", description: "Sonnet 新版提供标准回答与可选的扩展思考模式，同日公布 Claude Code 研究预览。", sourceUrl: "https://www.anthropic.com/news/claude-3-7-sonnet", artifact: "claude-3-7-sonnet-20250219", apiShutdown: "2026-02-19" },
  { date: "2025-05-22", provider: "Anthropic", name: "Claude Opus 4", event: "混合推理模型发布", description: "Claude 4 系列的 Opus 版本，发布重点为代码和需要多步骤执行的任务。", sourceUrl: "https://www.anthropic.com/news/claude-4", artifact: "claude-opus-4-20250514", apiShutdown: "2026-06-15" },
  { date: "2025-05-22", provider: "Anthropic", name: "Claude Sonnet 4", event: "混合推理模型发布", description: "Claude 4 系列的 Sonnet 版本，改进编码、推理与指令执行。", sourceUrl: "https://www.anthropic.com/news/claude-4", artifact: "claude-sonnet-4-20250514", apiShutdown: "2026-06-15" },
  { date: "2025-09-29", provider: "Anthropic", name: "Claude Sonnet 4.5", event: "模型发布", description: "更新 Sonnet 的编码、电脑操作与长程任务能力。", sourceUrl: "https://www.anthropic.com/news/claude-sonnet-4-5", artifact: "claude-sonnet-4-5-20250929", apiShutdown: "2026-11-30" },
  { date: "2025-11-18", provider: "Google", name: "Gemini 3 Pro", event: "Gemini API 预览与 Gemini 应用发布", description: "Gemini 3 首批发布型号，面向多模态推理和开发任务。", sourceUrl: "https://blog.google/innovation-and-ai/technology/developers-tools/gemini-3-developers/", artifact: "gemini-3-pro-preview" },
  { date: "2025-12-01", provider: "DeepSeek", name: "DeepSeek-V3.2", event: "API 升级", description: "发布时 deepseek-chat 和 deepseek-reasoner 分别对应 V3.2 的非思考与思考模式。", sourceUrl: `${DEEPSEEK_UPDATES}#date-2025-12-01`, artifact: "deepseek-ai/DeepSeek-V3.2" },
  { date: "2026-02-05", provider: "Anthropic", name: "Claude Opus 4.6", event: "模型发布", description: "强化复杂专业任务、长程编码和代理式工作，并提供 100 万 token 上下文测试版。", sourceUrl: "https://www.anthropic.com/news/claude-opus-4-6", artifact: "claude-opus-4-6" },
  { date: "2026-02-19", provider: "Google", name: "Gemini 3.1 Pro", event: "模型预览发布", description: "面向复杂推理和开发任务，发布时通过 Gemini API、Vertex AI 和部分产品开放。", sourceUrl: "https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-3-1-pro/", artifact: "gemini-3.1-pro-preview" },
  { date: "2026-03-17", provider: "OpenAI", name: "GPT-5.4 mini", event: "小型模型发布", description: "轻量 GPT-5.4 型号，面向编码辅助、图像理解和高吞吐工具调用。", sourceUrl: "https://openai.com/index/introducing-gpt-5-4-mini-and-nano/", artifact: "gpt-5.4-mini" },
  { date: "2026-03-17", provider: "OpenAI", name: "GPT-5.4 nano", event: "API 小型模型发布", description: "GPT-5.4 家族最小型号，首发为 API 模型，面向分类、抽取和排序。", sourceUrl: "https://openai.com/index/introducing-gpt-5-4-mini-and-nano/", artifact: "gpt-5.4-nano" },
  { date: "2026-04-23", provider: "OpenAI", name: "GPT-5.5", event: "模型发布", description: "面向编码、知识工作和复杂任务。发布日由 OpenAI 系统卡时间线记录。", sourceUrl: "https://deploymentsafety.openai.com/gpt-6-astra/gpt-6-astra.pdf#page=126", artifact: "gpt-5.5" },
  { date: "2026-04-24", provider: "DeepSeek", name: "DeepSeek-V4", event: "模型与 API 预览", description: "V4 预览包含 Pro 和 Flash，发布说明记录其 100 万 token 上下文。", sourceUrl: `${DEEPSEEK_UPDATES}#date-2026-04-24` },
  { date: "2026-05-19", provider: "Google", name: "Gemini 3.5 Flash", event: "模型发布", description: "面向快速执行、编码与多模态理解的 Flash 版本。", sourceUrl: "https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-3-5/", artifact: "gemini-3.5-flash" },
  { date: "2026-05-28", provider: "Anthropic", name: "Claude Opus 4.8", event: "模型发布", description: "改进编码、多步骤代理任务和专业工作中的一致性。", sourceUrl: "https://www.anthropic.com/news/claude-opus-4-8", artifact: "claude-opus-4-8" },
  { date: "2026-07-09", provider: "OpenAI", name: "GPT-5.6 Sol", event: "模型发布", description: "GPT-5.6 系列的高能力型号，发布范围包括多个 OpenAI 产品，分批向合资格计划开放。", sourceUrl: "https://openai.com/index/gpt-5-6/", artifact: "gpt-5.6-sol" },
  { date: "2026-07-09", provider: "OpenAI", name: "GPT-5.6 Terra", event: "模型发布", description: "GPT-5.6 系列的均衡型号，面向常规专业工作和开发。", sourceUrl: "https://openai.com/index/gpt-5-6/", artifact: "gpt-5.6-terra" },
  { date: "2026-07-09", provider: "OpenAI", name: "GPT-5.6 Luna", event: "模型发布", description: "GPT-5.6 系列的低延迟、低成本型号。", sourceUrl: "https://openai.com/index/gpt-5-6/", artifact: "gpt-5.6-luna" },
  { date: "2026-07-24", provider: "Anthropic", name: "Claude Opus 5", event: "模型发布", description: "Anthropic 发布 Opus 5，重点改进复杂工作和代理任务。", sourceUrl: "https://www.anthropic.com/news/claude-opus-5" },
  { date: "2026-09-02", provider: "Google", name: "Gemini 3.8 Flash", event: "模型发布", description: "更新 Flash 的推理和代码能力，维持 Flash 的速度与成本定位。", sourceUrl: "https://blog.google/innovation-and-ai/models-and-research/gemini-models/3-8-flash-and-3-8-flash-cyber/", artifact: "gemini-3.8-flash" },
  { date: "2026-09-03", provider: "OpenAI", name: "GPT-6 Astra", event: "模型首批开放", description: "GPT-6 系列首批推出 Astra，首日先向部分组织开放，随后分批扩展。", sourceUrl: "https://openai.com/index/gpt-6-astra/", artifact: "gpt-6-astra" },
  { date: "2026-09-10", provider: "DeepSeek", name: "DeepSeek-V4.1-Flash", event: "模型与 API 发布", description: "V4.1 Flash 支持原生视觉理解，首发通过 deepseek-flash 访问。", sourceUrl: `${DEEPSEEK_UPDATES}#date-2026-09-10`, artifact: "deepseek-flash" },
  { date: "2026-09-22", provider: "OpenAI", name: "GPT-6 Sol", event: "模型发布", description: "GPT-6 家族的日常工作型号，平衡模型能力、时延和成本。", sourceUrl: "https://openai.com/index/introducing-gpt-6-sol-and-luna/", artifact: "gpt-6-sol" },
  { date: "2026-09-22", provider: "OpenAI", name: "GPT-6 Luna", event: "模型发布", description: "GPT-6 家族的快速型号，面向高吞吐和成本敏感的应用。", sourceUrl: "https://openai.com/index/introducing-gpt-6-sol-and-luna/", artifact: "gpt-6-luna" },
  { date: "2026-09-22", provider: "Anthropic", name: "Claude Opus 5.5", event: "模型发布", description: "Claude 5.5 系列首批发布型号，面向复杂编码、代理和专业工作。", sourceUrl: "https://www.anthropic.com/claude-opus-5-5", artifact: "claude-opus-5-5" },
  { date: "2026-09-28", provider: "Anthropic", name: "Claude Sonnet 5.5", event: "模型发布", description: "Sonnet 系列更新，重点改进速度与执行成本。", sourceUrl: "https://www.anthropic.com/claude-sonnet-5-5", artifact: "claude-sonnet-5-5" },
  { date: "2026-09-29", provider: "OpenAI", name: "GPT-6.1 Sol", event: "模型与 API 发布", description: "面向编码、电脑操作和专业工作的 Sol 更新。", sourceUrl: OPENAI_API_CHANGELOG, artifact: "gpt-6.1-sol" },
  { date: "2026-10-07", provider: "Anthropic", name: "Claude Haiku 5.5", event: "模型发布", description: "面向摘要、分类和辅助子代理等高频任务的小型 Claude 模型。", sourceUrl: "https://www.anthropic.com/claude-haiku-5-5", artifact: "claude-haiku-5-5" },
  { date: "2026-10-17", provider: "DeepSeek", name: "DeepSeek-V4.1-Flash-1017", event: "快照与 API 更新", description: "发布 1017 更新并调整官方页面、App 与 API 对应的模型。", sourceUrl: `${DEEPSEEK_UPDATES}#date-2026-10-17`, artifact: "deepseek-ai/DeepSeek-V4.1-Flash-1017" },
  { date: "2026-10-26", provider: "OpenAI", name: "GPT-6.1 Terra", event: "模型与 API 分批上线", description: "面向视觉推理、电脑操作与写作的 Terra 型号。首发记录涉及 Work、Codex 与 API。", sourceUrl: OPENAI_MODEL_RELEASES, artifact: "gpt-6.1-terra" },
  { date: "2026-11-17", provider: "OpenAI", name: "GPT-6.2 Astra", event: "API 与产品发布", description: "GPT-6.2 的高能力型号，首发 API 支持文本或图像输入与文本输出。", sourceUrl: "https://openai.com/index/introducing-gpt-6-2-astra-sol/", artifact: "gpt-6.2-astra" },
  { date: "2026-12-11", provider: "OpenAI", name: "GPT-6.3 Astra", event: "原厂模型及 API 发布", description: "官方发布 GPT-6.3 Astra，API 模型标识 gpt-6.3-astra。发布事件不是具体评测运行的版本锁定；标准五档与 persistent 独立模式在日期资料区分别展示。", sourceUrl: "https://openai.com/index/introducing-gpt-6-3-astra/", artifact: "gpt-6.3-astra", relatedSources: [{ label: "OpenAI 模型 API 文档", url: "https://developers.openai.com/api/docs/models/gpt-6.3-astra" }, { label: "官方发布记录", url: OPENAI_MODEL_RELEASES }] },
  { date: "2026-11-17", provider: "OpenAI", name: "GPT-6.2 Sol", event: "API 与产品发布", description: "与 Astra 同日发布，平衡多步骤任务表现和成本。", sourceUrl: "https://openai.com/index/introducing-gpt-6-2-astra-sol/", artifact: "gpt-6.2-sol" },
  { date: "2023-03-14", provider: "OpenAI", name: "GPT-4 0314", event: "API 首批固定快照", description: "GPT-4 初始文本 API 定版快照，首发通过候补名单开放。", sourceUrl: "https://openai.com/index/gpt-4-research/", artifact: "gpt-4-0314", apiShutdown: "2026-03-26" },
  { date: "2023-06-13", provider: "OpenAI", name: "GPT-4 32K 0613", event: "API 长上下文固定快照", description: "32K 版本的 0613 快照与 8K 版本分别提供，支持函数调用。", sourceUrl: GPT_FUNCTION_CALLING, artifact: "gpt-4-32k-0613", apiShutdown: "2025-06-06" },
  { date: "2023-11-06", provider: "OpenAI", name: "GPT-4 Turbo with Vision", event: "DevDay 视觉 API 预览", description: "发布带视觉输入的 Turbo 预览，图像与文本均可作为输入。", sourceUrl: GPT_DEVDAY_2023, artifact: "gpt-4-vision-preview", apiShutdown: "2024-12-06" },
  { date: "2024-04-09", provider: "OpenAI", name: "GPT-4 Turbo 0409", event: "API 正式快照", description: "GPT-4 Turbo 的 0409 正式快照，支持视觉输入。", sourceUrl: "https://developers.openai.com/api/docs/models/gpt-4-turbo", artifact: "gpt-4-turbo-2024-04-09", apiShutdown: "2026-10-23" },
  { date: "2024-08-06", provider: "OpenAI", name: "GPT-4o 0806", event: "API 固定快照发布", description: "与 API Structured Outputs 同日发布，支持针对开发者指定 JSON Schema 的结构化输出。", sourceUrl: OPENAI_API_CHANGELOG, artifact: "gpt-4o-2024-08-06" },
  { date: "2024-11-20", provider: "OpenAI", name: "GPT-4o 1120", event: "API 固定快照发布", description: "官方 API 更新日志记录 GPT-4o 系列的 11 月固定快照。", sourceUrl: OPENAI_API_CHANGELOG, artifact: "gpt-4o-2024-11-20" },
  { date: "2025-11-13", provider: "OpenAI", name: "GPT-5.1 API", event: "API 发布", description: "GPT-5.1 正式上线 Responses 与 Chat Completions API，新增默认 none 推理设置。", sourceUrl: OPENAI_API_CHANGELOG, artifact: "gpt-5.1", scope: "API · ChatGPT 产品在 11 月 12 日发布" },
  { date: "2026-09-30", provider: "Google", name: "Gemini 4 Argon", event: "系列发布公告", description: "Google 公布 Gemini 4 Argon，后续于 10 月 13 日向开发者及符合条件的应用订阅用户开放。", sourceUrl: "https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-argon/", relatedSources: [{ label: "Google 开发者开放公告", url: "https://blog.google/innovation-and-ai/technology/developers-tools/build-with-gemini-4-argon/" }] },
  { date: "2026-11-10", provider: "Google", name: "Gemini 4 Carbon", event: "Gemini API 与企业版发布", description: "Gemini 4 的低时延模型，面向编码与任务执行。", sourceUrl: "https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-4-carbon-now-available/" },
  { date: "2026-11-18", provider: "Google", name: "Gemini 4 Neon", event: "Gemini API 与产品分批上线", description: "Gemini 4 系列的专业和开发任务模型，首发在 Gemini API 及部分 Google 产品分批开放。", sourceUrl: "https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-neon/" },
  { date: "2024-06-27", provider: "Google", name: "Gemma 2", event: "权重发布", description: "新一代 Gemma 首批推出 9B 和 27B 权重。", sourceUrl: "https://blog.google/innovation-and-ai/technology/developers-tools/google-gemma-2/" },
  { date: "2025-03-12", provider: "Google", name: "Gemma 3", event: "权重发布", description: "发布 1B、4B、12B 和 27B 权重，其中 4B、12B 和 27B 支持图像输入。", sourceUrl: "https://blog.google/innovation-and-ai/technology/developers-tools/gemma-3/" },
  { date: "2025-05-28", provider: "DeepSeek", name: "DeepSeek-R1-0528", event: "权重与 API 快照更新", description: "发布 R1 的 0528 版，并更新当时 deepseek-reasoner 对应的模型。", sourceUrl: "https://api-docs.deepseek.com/news/news250528/", artifact: "deepseek-ai/DeepSeek-R1-0528" },
  { date: "2026-02-16", provider: "Qwen", name: "Qwen3.5-397B-A17B", event: "系列首批权重发布", description: "Qwen3.5 的首个模型，采用原生视觉语言混合专家架构，397B 总参数、17B 激活。", sourceUrl: "https://github.com/QwenLM/Qwen3.8#news", artifact: "Qwen/Qwen3.5-397B-A17B" },
  { date: "2026-02-17", provider: "Anthropic", name: "Claude Sonnet 4.6", event: "模型发布", description: "迭代 Sonnet 的编码、电脑操作、长程推理和专业工作能力。", sourceUrl: "https://www.anthropic.com/news/claude-sonnet-4-6", artifact: "claude-sonnet-4-6" },
  { date: "2026-04-02", provider: "Google", name: "Gemma 4", event: "权重发布", description: "Google 发布 31B、26B MoE、E4B 和 E2B，采用 Apache 2.0 许可。", sourceUrl: "https://blog.google/innovation-and-ai/technology/developers-tools/gemma-4/" },
  { date: "2026-06-30", provider: "Anthropic", name: "Claude Sonnet 5", event: "模型发布", description: "更新 Sonnet 的任务规划、工具使用、编码和专业工作能力。", sourceUrl: "https://www.anthropic.com/news/claude-sonnet-5", artifact: "claude-sonnet-5" },
  { date: "2026-11-09", provider: "Anthropic", name: "Claude Fable 5.2", event: "模型发布", description: "Anthropic 同日公布 Fable 5.2 与 Mythos 5.2，面向复杂编码、金融和科研任务。", sourceUrl: "https://www.anthropic.com/claude-fable-and-mythos-5-2", artifact: "claude-fable-5-2" },
  { date: "2026-11-09", provider: "Anthropic", name: "Claude Mythos 5.2", event: "模型发布公告", description: "与 Fable 5.2 同批发布的新版本。首发使用资格依 Anthropic 发行方公告。", sourceUrl: "https://www.anthropic.com/claude-fable-and-mythos-5-2", artifact: "claude-mythos-5-2" },
  { date: "2026-12-21", provider: "Anthropic", name: "Claude Opus 5.6", event: "原厂模型发布", description: "发布公告同日列出 Opus 5.6 和 Sonnet 5.6。模型发布与评测运行分开记录。", sourceUrl: "https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6", relatedSources: [{ label: "Opus API 文档", url: "https://platform.claude.com/docs/en/models/opus-5-6/overview" }] },
  { date: "2026-12-21", provider: "Anthropic", name: "Claude Sonnet 5.6", event: "原厂模型发布", description: "厂商 API 模型标识 claude-sonnet-5-6；不是受测端点或锁定构建的证明。", sourceUrl: "https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6", artifact: "claude-sonnet-5-6", relatedSources: [{ label: "Sonnet API 文档", url: "https://platform.claude.com/docs/en/models/sonnet-5-6/overview" }] },
  { date: "2026-12-18", provider: "Google", name: "Gemini Helium", event: "厂商模型发布", description: "厂商发布记录 Gemini API 与 AI Studio 等渠道上线；后续原厂 API changelog 明确 gemini-helium 于 12/18 GA。与 Hydrogen 独立。", sourceUrl: "https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-helium/", relatedSources: [{ label: "官方模型卡", url: "https://deepmind.google/models/model-cards/gemini-helium/" },{ label: "API 官方上线记录", url: "https://aistudio.google.com/docs/changelog#12-18-2026" }] },
  { date: "2026-12-21", provider: "Kimi", name: "Kimi K3.2 Flash", event: "Kimi Code 渠道上线", description: "Kimi Code 12/21 更新列出 k3.2-flash；通用 API 文档标识并非已开放证据。", sourceUrl: "https://www.kimi.com/code/docs/en/kimi-code/whats-new.html", scope: "Kimi Code；通用 API 和权重发布日期未核", relatedSources: [{ label: "官方模型发布文", url: "https://www.kimi.com/en/blog/kimi-k3-2-flash" }, { label: "API 文档", url: "https://platform.kimi.ai/docs/guide/kimi-k3-2-flash-quickstart" }] },
  { date: "2026-10-23", provider: "Kimi", name: "Kimi K3.1 Pro", event: "Kimi Code 渠道上线", description: "Kimi Code 更新记录 K3.1 Pro 上线。此日期是所列产品渠道的上线记录，不代表具体 API 运行版本。", sourceUrl: "https://www.kimi.com/code/docs/en/kimi-code/whats-new.html", scope: "Kimi Code", relatedSources: [{ label: "原厂发布文", url: "https://www.kimi.com/en/blog/kimi-k3-1-pro" }] },
  {date:"2026-10-12",provider:"Meta",name:"Muse Wonder",event:"普通模型与 Model API 发布",description:"普通 Muse Wonder 标准 API 与 Muse Code 上线，Full 是独立订阅渠道，不由普通 max 选取。",sourceUrl:"https://dev.meta.ai/resources/blog/build-with-muse-wonder",relatedSources:[{label:"原厂研究发布",url:"https://research.meta.ai/blog/muse-wonder"},{label:"普通 API 文档",url:"https://dev.meta.ai/docs/muse-wonder"}]},
  { date:"2026-10-12",provider:"Meta",name:"Muse Wonder Full",event:"Muse Code 订阅渠道发布",description:"厂商发布 Muse Wonder Full，区分普通 Muse Wonder API。仅发布渠道记录，不声称 Full 有已核 API ID 或新增固定档。",sourceUrl:"https://dev.meta.ai/resources/blog/build-with-muse-wonder",scope:"Muse Code 订阅版 Full",relatedSources:[{label:"普通 Wonder API 文档（非 Full）",url:"https://dev.meta.ai/docs/muse-wonder"}] },
  { date:"2026-12-17",provider:"Mistral",name:"Mistral 5 Flash",event:"公开预览",description:"厂商公开预览发布说明列明 API 及开放权重信息；未证明实际测次构建或推理选项。",sourceUrl:"https://docs.mistral.ai/resources/release-notes/2026-12-17-mistral-5-nano-and-flash-public-preview/",scope:"Public Preview",relatedSources:[{label:"原厂模型文档",url:"https://docs.mistral.ai/models/mistral-5-flash"}] },
  { date:"2026-12-17",provider:"Mistral",name:"Mistral 5 Nano",event:"公开预览及开放权重发布",description:"厂商同日开放托管 API 公共预览与指定开放权重许可；两渠道及具体部署配置须分别登记。",sourceUrl:"https://docs.mistral.ai/resources/release-notes/2026-12-17-mistral-5-nano-and-flash-public-preview/",scope:"Hosted API Public Preview 与开放权重",relatedSources:[{label:"原厂模型文档",url:"https://docs.mistral.ai/models/mistral-5-nano"}] },
  { date:"2026-11-16",provider:"Alibaba",name:"Qwen4 Max",event:"原厂正式模型发布",description:"Qwen4 Max 发布；现行 API 的 preview 路由与当时具体模型版本、历史作品身份分开记录。",sourceUrl:"https://qwen.ai/blog/qwen4-max",relatedSources:[{label:"正式 API 及历史 preview 状态",url:"https://www.alibabacloud.com/help/en/model-studio/qwen4-max"}] },
  { date:"2026-12-01",provider:"StepFun",name:"Step 5",event:"原厂正式模型发布",description:"正式 Step 5 与早期 Preview 区别；发布事件不是某次运行的版本或端点。",sourceUrl:"https://www.stepfun.com/news/step-5",relatedSources:[{label:"原厂 Step 5 模型文档",url:"https://platform.stepfun.ai/docs/en/guides/models/step-5"}] },
  {date:"2026-12-07",provider:"Meta",name:"Muse Ember 1.1",event:"开发者模型发布",description:"12/07 Muse Code 与 Model API 上线，12/08研究文；标准模式 1.0/1.1 不合并。",sourceUrl:"https://dev.meta.ai/resources/blog/build-with-muse-ember-1-1",relatedSources:[{label:"原厂研究文（12/08）",url:"https://research.meta.ai/blog/muse-ember-1-1"}]},
  {date:"2026-12-01",provider:"Amazon",name:"Amazon Ergo",event:"开放权重与 Bedrock 发布",description:"Ergo-1.0 开放权重发布；Bedrock固定推理强度，不据接受的参数创建多个实测档。",sourceUrl:"https://www.aboutamazon.com/amazon-ergo",artifact:"Amazon-FMR/Ergo",relatedSources:[{label:"Bedrock 官方模型卡",url:"https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html"}]},
  {date:"2026-12-03",provider:"MiniMax",name:"MiniMax-M4",event:"厂商模型发布记录",description:"厂商模型记录12/03，研究文章目录12/04；API、M Plan、MiniMax Code 为发布渠道，权重实际开放日期不据发布预告推断。",sourceUrl:"https://platform.minimax.io/docs/release-notes/models",relatedSources:[{label:"研究发布",url:"https://www.minimax.io/blog/m4"},{label:"研究文目录（12/04）",url:"https://www.minimax.io/blog"}]},
  {date:"2026-11-23",provider:"Z AI",name:"GLM-5.4",event:"模型发布",description:"11/23模型上线；12/02标准API另行上线，不能据上线日期推断某次运行。",sourceUrl:"https://docs.bigmodel.cn/cn/update/new-releases",relatedSources:[{label:"原厂研究发布",url:"https://z.ai/blog/glm-5.4?lang=en"},{label:"标准 API 文档",url:"https://docs.z.ai/guides/llm/glm-5.4"}]},
  {date:"2026-11-12",provider:"Google",name:"Gemini 4 Hydrogen",event:"模型发布与 API GA",description:"原厂上线 gemini-4-hydrogen；后继 Helium 是独立 ID。截至核验日未列 Hydrogen 停用日期。",sourceUrl:"https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-hydrogen/",relatedSources:[{label:"官方API上线",url:"https://aistudio.google.com/docs/changelog#11-12-2026"}]},
  {date:"2026-12-14",provider:"DeepSeek",name:"DeepSeek V4.1 Flash 1214",event:"Web/App/API 更新与独立权重发布",description:"1214 是独立更新；deepseek-flash 为现行可迁移服务而非固定旧版本选择器。",sourceUrl:"https://api-docs.deepseek.com/news/news261214/",artifact:"deepseek-ai/DeepSeek-V4.1-Flash-1214",relatedSources:[{label:"厂商权重原卡",url:"https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214"},{label:"官方更新记录",url:"https://api-docs.deepseek.com/updates/"}]},
];

function presetFromRelease(release: ModelRelease): ModelPreset {
  const { date, provider, name, event, description, sourceUrl, artifact, scope, apiShutdown, relatedSources = [] } = release;
  const facts = [
    { label: "历史日期", value: date },
    { label: "发布事件", value: event },
  ];
  if (artifact) facts.push({ label: "历史型号或权重标识", value: artifact });
  if (scope) facts.push({ label: "记录范围", value: scope });
  if (apiShutdown) facts.push({ label: `${provider} API 公告中的停用日期`, value: apiShutdown });
  const retirementUrl = provider === "Anthropic" ? ANTHROPIC_API_RETIREMENTS : OPENAI_API_RETIREMENTS;
  return {
    id: `release:${provider}:${name}`,
    provider,
    name,
    timelineDate: { value: date, kind: "release" },
    keywords: [date, event, artifact, scope].filter(Boolean).join(" "),
    details: {
      version: artifact,
      purpose: event,
      description,
      sourceKind: "first-party",
      sourceUrl,
      facts,
      relatedSources: apiShutdown ? [...relatedSources, { label: `${provider} API 模型停用公告`, url: retirementUrl }] : relatedSources,
    },
  };
}

export const MODEL_RELEASE_HISTORY: readonly ModelPreset[] = [...RELEASES]
  .sort((left, right) => left.date.localeCompare(right.date))
  .map(presetFromRelease);
