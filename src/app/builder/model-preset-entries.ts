import { officialModelDetails } from "./published-model-details";
import { PROVIDER_CATALOG } from "./provider-catalog";

export interface ModelIdentity {
  name: string;
  provider: string;
}

export interface ModelCardDetails {
  facts?: readonly { label: string; value: string }[];
  relatedSources?: readonly { label: string; url: string }[];
  version?: string;
  purpose?: string;
  description?: string;
  sourceUrl?: string;
  sourceKind?: "first-party" | "reference";
}

export interface ModelPreset extends ModelIdentity {
  timelineDate?: { value: string; kind: "release" | "submission" | "registry" | "repository" | "evaluation" };
  family?: { base: ModelPreset | undefined; variants: readonly ModelPreset[] };
  id: string;
  keywords?: string;
  note?: string;
  details?: ModelCardDetails;
  references?: {
    historical?: ModelPreset;
    omniDoc?: ModelPreset;
    releases?: readonly ModelPreset[];
    endpoints?: readonly ModelPreset[];
  };
}

export const IMAGE_MODEL_PRESETS: readonly ModelPreset[] = [
  { id: "Google:Nano Banana", name: "Nano Banana", provider: "Google", keywords: "Google Gemini 2.5 Flash Image 图像生成",
    details: officialModelDetails("Gemini 2.5 Flash Image", "图像生成与编辑", "Google 的 Gemini 原生图像生成模型。", "https://deepmind.google/models/gemini-image/") },
  { id: "Google:Nano Banana Pro", name: "Nano Banana Pro", provider: "Google", keywords: "Google Gemini 3 Pro Image 图像生成",
    details: officialModelDetails("Gemini 3 Pro Image", "图像生成与编辑", "Google 的 Gemini 原生图像生成模型。", "https://deepmind.google/models/gemini-image/") },
  { id: "Google:Nano Banana 2", name: "Nano Banana 2", provider: "Google", keywords: "Google Gemini 3.1 Flash Image 图像生成",
    details: officialModelDetails("Gemini 3.1 Flash Image", "图像生成与编辑", "Google 的 Gemini 原生图像生成模型。", "https://deepmind.google/models/gemini-image/") },
  { id: "Midjourney:Midjourney v6", name: "Midjourney v6", provider: "Midjourney", keywords: "Midjourney v6 Midjourney 图像生成",
    details: officialModelDetails("Midjourney v6", "图像生成", "Midjourney 发布的图像生成模型。", "https://docs.midjourney.com/hc/en-us/articles/32199405667853-Version") },
  { id: "Midjourney:Midjourney v6.1", name: "Midjourney v6.1", provider: "Midjourney", keywords: "Midjourney v6.1 Midjourney 图像生成",
    details: officialModelDetails("Midjourney v6.1", "图像生成", "Midjourney 发布的图像生成模型。", "https://docs.midjourney.com/hc/en-us/articles/32199405667853-Version") },
  { id: "Midjourney:Midjourney v7", name: "Midjourney v7", provider: "Midjourney", keywords: "Midjourney v7 Midjourney 图像生成",
    details: officialModelDetails("Midjourney v7", "图像生成", "Midjourney 发布的图像生成模型。", "https://docs.midjourney.com/hc/en-us/articles/32199405667853-Version") },
  { id: "Ideogram:Ideogram 2.0", name: "Ideogram 2.0", provider: "Ideogram", keywords: "Ideogram 2.0 Ideogram 图像生成",
    details: officialModelDetails("Ideogram 2.0", "图像生成", "Ideogram 发布的图像生成模型。", "https://ideogram.ai/features/about/") },
  { id: "Ideogram:Ideogram 3.0", name: "Ideogram 3.0", provider: "Ideogram", keywords: "Ideogram 3.0 Ideogram 图像生成",
    details: officialModelDetails("Ideogram 3.0", "图像生成", "Ideogram 发布的图像生成模型。", "https://ideogram.ai/features/about/") },
  { id: "Google:Imagen 3", name: "Imagen 3", provider: "Google", keywords: "Imagen 3 Google 图像生成",
    details: officialModelDetails("Imagen 3", "图像生成", "Google 发布的图像生成模型。", "https://cloud.google.com/gemini-enterprise-agent-platform/generative-ai/pricing") },
  { id: "Google:Imagen 4", name: "Imagen 4", provider: "Google", keywords: "Imagen 4 Google 图像生成",
    details: officialModelDetails("Imagen 4", "图像生成", "Google 发布的图像生成模型。", "https://cloud.google.com/gemini-enterprise-agent-platform/generative-ai/pricing") },
  { id: "Google:Imagen 4 Ultra", name: "Imagen 4 Ultra", provider: "Google", keywords: "Imagen 4 Ultra Google 图像生成",
    details: officialModelDetails("Imagen 4 Ultra", "图像生成", "Google 发布的图像生成模型。", "https://cloud.google.com/gemini-enterprise-agent-platform/generative-ai/pricing") },
  { id: "Adobe:Firefly Image 3", name: "Firefly Image 3", provider: "Adobe", keywords: "Firefly Image 3 Adobe 图像生成",
    details: officialModelDetails("Firefly Image 3", "图像生成", "Adobe 发布的图像生成模型。", "https://www.adobe.com/cc-shared/assets/pdf/business/teams/sdk/firefly-image-model-4-guide.pdf") },
  { id: "Adobe:Firefly Image 4", name: "Firefly Image 4", provider: "Adobe", keywords: "Firefly Image 4 Adobe 图像生成",
    details: officialModelDetails("Firefly Image 4", "图像生成", "Adobe 发布的图像生成模型。", "https://www.adobe.com/cc-shared/assets/pdf/business/teams/sdk/firefly-image-model-4-guide.pdf") },
  { id: "OpenAI:DALL-E 3", name: "DALL-E 3", provider: "OpenAI", keywords: "DALL-E 3 OpenAI 图像生成",
    details: officialModelDetails("DALL-E 3", "图像生成", "OpenAI 发布的图像生成模型。", "https://openai.com/index/dall-e-3/") },
  { id: "sd15", name: "Stable Diffusion v1.5", provider: "Runway", keywords: "SD 1.5 SD15 CompVis" },
  { id: "sd3-medium", name: "Stable Diffusion 3 Medium", provider: "Stability AI", keywords: "SD3 SD 3",
    details: officialModelDetails("SD3 · Medium", "文本生成图像", "采用多模态扩散 Transformer，支持细节丰富的提示词与图中文字生成。", "https://huggingface.co/stabilityai/stable-diffusion-3-medium") },
  { id: "sdxl-base-1.0", name: "Stable Diffusion XL Base 1.0", provider: "Stability AI", keywords: "SDXL SD XL",
    details: officialModelDetails("SDXL · Base 1.0", "文本生成图像与图像微调", "基础模型可独立生成图像，也可配合单独的 Refiner 检查点处理最后的去噪步骤。", "https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0") },
  { id: "z-image", name: "Z-Image", provider: "Tongyi-MAI", keywords: "造相 通义 阿里巴巴 Alibaba",
    details: officialModelDetails("Base · 6B", "文本生成图像与下游微调", "6B 单流扩散 Transformer 基础版本。", "https://huggingface.co/Tongyi-MAI/Z-Image") },
  { id: "z-image-turbo", name: "Z-Image-Turbo", provider: "Tongyi-MAI", keywords: "ZIT 造相 通义 千问 Qwen 阿里巴巴 Alibaba",
    details: officialModelDetails("Turbo · 6B", "少步文生图与图中文字生成", "Z-Image 系列的蒸馏版本，面向快速生成，支持中英文图中文字。", "https://huggingface.co/Tongyi-MAI/Z-Image-Turbo") },
  { id: "flux-1-dev", name: "FLUX.1 [dev]", provider: "Black Forest Labs", keywords: "FLUX.1-dev FLUX 1 Dev BFL",
    details: officialModelDetails("FLUX.1 [dev] · 12B", "文本生成图像", "12B 矫正流 Transformer，经引导蒸馏。下载页面包含权重许可与访问条件。", "https://huggingface.co/black-forest-labs/FLUX.1-dev") },
];

const ANIMA_WEIGHTS_URL = "https://huggingface.co/circlestone-labs/Anima/blob/6e0b2da2112573380abfb6a1435a60a994b254f2/split_files/diffusion_models";

export const ANIME_MODEL_PRESETS: readonly ModelPreset[] = [
  { id: "OpenMOSS:MOSS Image", name: "MOSS Image", provider: "OpenMOSS", keywords: "MOSS MOSS Image MOSS Anime OpenMOSS 模思 二次元 图像生成",
    details: officialModelDetails("MOSS Image", "二次元与通用图像生成", "OpenMOSS 团队发布的图像生成模型（含 BASE 与 Anime 档位）。", "https://github.com/OpenMOSS") },
  { id: "Niji:Niji 6", name: "Niji 6", provider: "Niji", keywords: "Niji 6 Niji 二次元图像生成",
    details: officialModelDetails("Niji 6", "二次元图像生成", "Niji 发布的二次元图像生成模型。", "https://docs.midjourney.com/hc/en-us/articles/33329788681101-Legacy-Features") },
  { id: "illustrious-xl", name: "Illustrious XL", provider: "OnomaAI Research", keywords: "Illustrious-XL ILXL",
    details: officialModelDetails("系列条目 · 来源为 v0.1", "二次元插画与下游微调", "作者的早期发布页面包含 v0.1 Base 与 Guided 的说明。", "https://huggingface.co/OnomaAIResearch/Illustrious-xl-early-release-v0") },
  { id: "illustrious-xl-v1.1", name: "Illustrious XL v1.1", provider: "OnomaAI Research", keywords: "Illustrious-XL ILXL",
    details: officialModelDetails("v1.1", "自然语言提示的二次元插画", "在 v1.0 上继续训练的改进版本，作者调整了稳定性和角色理解。", "https://huggingface.co/OnomaAIResearch/Illustrious-XL-v1.1") },
  { id: "noobai-xl", name: "NoobAI-XL 1.1", provider: "Laxhar Dream Lab", keywords: "NoobAI XL",
    details: officialModelDetails("1.1", "二次元文生图", "Laxhar Dream Lab 发布的 1.1 检查点，使用 Stable Diffusion XL 管线。", "https://huggingface.co/Laxhar/noobai-XL-1.1") },
  { id: "anima", name: "Anima", provider: "CircleStone Labs", keywords: "Comfy Org 二次元",
    details: officialModelDetails("系列条目", "二次元与非写实插画", "由 CircleStone Labs 与 Comfy Org 合作，作者页面列出 Base、Aesthetic 与 Turbo。", "https://huggingface.co/circlestone-labs/Anima") },
  { id: "anima-base-1.0", name: "Anima-Base v1.0", provider: "CircleStone Labs", keywords: "Comfy Org LoRA 二次元",
    details: officialModelDetails("Base · v1.0", "二次元插画、风格探索与 LoRA 训练", "作者提供的预训练基础检查点，对应 anima-base-v1.0.safetensors。", `${ANIMA_WEIGHTS_URL}/anima-base-v1.0.safetensors`) },
  { id: "anima-aesthetic-1.0", name: "Anima-Aesthetic v1.0", provider: "CircleStone Labs", keywords: "Comfy Org 二次元 Aesthetic",
    details: officialModelDetails("Aesthetic · v1.0", "二次元插画", "官方 Aesthetic v1.0 检查点，对应 anima-aesthetic-v1.0.safetensors。", `${ANIMA_WEIGHTS_URL}/anima-aesthetic-v1.0.safetensors`) },
  { id: "anima-aesthetic-1.0b", name: "Anima-Aesthetic v1.0b", provider: "CircleStone Labs", keywords: "Comfy Org 二次元 Aesthetic",
    details: officialModelDetails("Aesthetic · v1.0b", "二次元插画", "官方 Aesthetic v1.0b 检查点，对应 anima-aesthetic-v1.0b.safetensors。", `${ANIMA_WEIGHTS_URL}/anima-aesthetic-v1.0b.safetensors`) },
  { id: "anima-aesthetic-1.1", name: "Anima-Aesthetic v1.1", provider: "CircleStone Labs", keywords: "Comfy Org 二次元",
    details: officialModelDetails("Aesthetic · v1.1", "二次元成图与固定风格", "Aesthetic 系列通过微调提高默认画风的一致性，官方权重文件为 anima-aesthetic-v1.1.safetensors。", `${ANIMA_WEIGHTS_URL}/anima-aesthetic-v1.1.safetensors`) },
  { id: "anima-turbo-1.0", name: "Anima-Turbo v1.0", provider: "CircleStone Labs", keywords: "Comfy Org 二次元 蒸馏",
    details: officialModelDetails("Turbo · v1.0", "快速二次元插画与提示词试稿", "Turbo 系列采用蒸馏，官方 v1.0 检查点可用于版本对比。", `${ANIMA_WEIGHTS_URL}/anima-turbo-v1.0.safetensors`) },
  { id: "anima-turbo-1.1", name: "Anima-Turbo v1.1", provider: "CircleStone Labs", keywords: "Comfy Org 二次元 蒸馏",
    details: officialModelDetails("Turbo · v1.1", "快速二次元插画与提示词试稿", "官方仓库列出独立的 Turbo v1.1 蒸馏权重，可与 v1.0 分开记录。", `${ANIMA_WEIGHTS_URL}/anima-turbo-v1.1.safetensors`) },
  { id: "anima-preview-1", name: "Anima Preview", provider: "CircleStone Labs", keywords: "Comfy Org 二次元 Preview 1 preview1 首个预览",
    details: officialModelDetails("Preview", "二次元插画与历史版本对比", "官方首个预览检查点，对应 anima-preview.safetensors。", `${ANIMA_WEIGHTS_URL}/anima-preview.safetensors`) },
  { id: "anima-preview-2", name: "Anima Preview 2", provider: "CircleStone Labs", keywords: "Comfy Org 二次元 preview2",
    details: officialModelDetails("Preview 2", "二次元插画与历史版本对比", "官方第二个预览检查点，对应 anima-preview2.safetensors。", `${ANIMA_WEIGHTS_URL}/anima-preview2.safetensors`) },
  { id: "anima-preview-3", name: "Anima Preview 3", provider: "CircleStone Labs", keywords: "Comfy Org 二次元 preview3",
    details: officialModelDetails("Preview 3 · Base", "二次元文生图与历史版本对比", "第三个预览版的基础检查点，对应 anima-preview3-base.safetensors。", `${ANIMA_WEIGHTS_URL}/anima-preview3-base.safetensors`) },
  { id: "novelai-v5-full", name: "NovelAI Diffusion V5 Full", provider: "Anlatan", keywords: "NAI 5",
    details: officialModelDetails("V5 · Full", "自然语言提示、多角色二次元插画", "NovelAI 托管版本，采用覆盖范围较广的训练数据。", "https://docs.novelai.net/en/image/models/") },
  { id: "novelai-v5-curated", name: "NovelAI Diffusion V5 Curated", provider: "Anlatan", keywords: "NAI 5",
    details: officialModelDetails("V5 · Curated", "自然语言提示、精选风格二次元插画", "NovelAI 托管版本，使用经筛选的训练数据。", "https://docs.novelai.net/en/image/models/") },
  { id: "novelai-v45-full", name: "NovelAI Diffusion V4.5 Full", provider: "Anlatan", keywords: "NAI 4.5",
    details: officialModelDetails("V4.5 · Full", "二次元插画与历史版本对比", "NovelAI V4.5 的 Full 版本，训练数据的覆盖范围较广。", "https://docs.novelai.net/en/image/models/") },
  { id: "novelai-v45-curated", name: "NovelAI Diffusion V4.5 Curated", provider: "Anlatan", keywords: "NAI 4.5",
    details: officialModelDetails("V4.5 · Curated", "二次元插画与历史版本对比", "NovelAI V4.5 的 Curated 版本，使用经筛选的训练数据。", "https://docs.novelai.net/en/image/models/") },
];

export const WAI_MODEL_PRESETS: readonly ModelPreset[] = Array.from({ length: 17 }, (_, index) => {
  const version = index + 1;
  return { id: `wai-v${version}`, name: `WAI v${version}`, provider: "WAI", keywords: "光辉 Civitai C站 自定义版本位 WAI-Illustrious" };
});

const COMMUNITY_GAME_PRESETS: readonly ModelPreset[] = [
  { id: "genshin", name: "ImpactGenshin Image 7.2", provider: "原神", keywords: "Genshin Impact" },
  { id: "star-rail", name: "Star Rail Image", provider: "崩坏：星穹铁道", keywords: "崩铁 星铁 Honkai Star Rail" },
  { id: "zenless", name: "Zenless Image", provider: "绝区零", keywords: "ZZZ Zenless Zone Zero" },
];

export const ENTERTAINMENT_MODEL_PRESETS: readonly ModelPreset[] = [
  ...PROVIDER_CATALOG.filter(({ category, name }) => category === "games" && name !== "Minecraft").map(({ name, alias }): ModelPreset => {
    const existingPreset = COMMUNITY_GAME_PRESETS.find(({ provider }) => provider === name);
    return {
      id: existingPreset?.id ?? `game:${name}`,
      name: existingPreset?.name ?? name,
      provider: name,
      keywords: [alias, existingPreset?.keywords, "二游 二次元游戏"].filter(Boolean).join(" "),
      note: "二次元游戏",
    };
  }),
  { id: "nailong", name: "Naiwa 1.0", provider: "奶蛙", keywords: "奶蛙 奶龙 Nailong Nailoong 大笑奶蛙 1.0 Meme 梗图", note: "Meme 梗图" },
  { id: "rollwood", name: "Rollwood 2.0", provider: "滚木", keywords: "滚木 棍木 棍母 电棍 复仇滚木 The Log 皇室战争 Clash Royale Meme 梗图 2.0", note: "Meme 梗图" },
  { id: "craftmine", name: "我的世界（Minecraft）", provider: "Minecraft",
    keywords: "CraftMine CraftMine Image 26.4 我的世界 Minecraft MC 沙盒游戏", note: "沙盒游戏" },
];
