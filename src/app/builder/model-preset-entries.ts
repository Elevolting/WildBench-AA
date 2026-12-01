export interface ModelIdentity {
  name: string;
  provider: string;
}

export interface ModelPreset extends ModelIdentity {
  id: string;
  keywords?: string;
  note?: string;
}

export const IMAGE_MODEL_PRESETS: readonly ModelPreset[] = [
  { id: "sd15", name: "Stable Diffusion v1.5", provider: "Runway", keywords: "SD 1.5 SD15 CompVis" },
  { id: "sd3-medium", name: "Stable Diffusion 3 Medium", provider: "Stability AI", keywords: "SD3 SD 3" },
  { id: "z-image", name: "Z-Image", provider: "Tongyi-MAI", keywords: "造相 通义 阿里巴巴 Alibaba" },
  { id: "z-image-turbo", name: "Z-Image-Turbo", provider: "Tongyi-MAI", keywords: "造相 通义 阿里巴巴 Alibaba" },
];

export const ANIME_MODEL_PRESETS: readonly ModelPreset[] = [
  { id: "illustrious-xl", name: "Illustrious XL", provider: "OnomaAI Research", keywords: "Illustrious-XL ILXL" },
  { id: "noobai-xl", name: "NoobAI-XL 1.1", provider: "Laxhar Dream Lab", keywords: "NoobAI XL" },
  { id: "anima", name: "Anima", provider: "CircleStone Labs" },
  { id: "novelai-v5-full", name: "NovelAI Diffusion V5 Full", provider: "Anlatan", keywords: "NAI 5" },
  { id: "novelai-v5-curated", name: "NovelAI Diffusion V5 Curated", provider: "Anlatan", keywords: "NAI 5" },
  { id: "novelai-v45-full", name: "NovelAI Diffusion V4.5 Full", provider: "Anlatan", keywords: "NAI 4.5" },
  { id: "novelai-v45-curated", name: "NovelAI Diffusion V4.5 Curated", provider: "Anlatan", keywords: "NAI 4.5" },
];

export const WAI_MODEL_PRESETS: readonly ModelPreset[] = Array.from({ length: 17 }, (_, index) => {
  const version = index + 1;
  return { id: `wai-v${version}`, name: `WAI v${version}`, provider: "WAI", keywords: "自定义版本位 WAI-Illustrious" };
});

export const ENTERTAINMENT_MODEL_PRESETS: readonly ModelPreset[] = [
  { id: "nailong", name: "Naiwa 1.0", provider: "奶蛙", keywords: "奶蛙 奶龙 Nailong 1.0 Meme" },
  { id: "rollwood", name: "Rollwood 2.0", provider: "滚木", keywords: "滚木 棍木 棍母 电棍 Meme 2.0" },
  { id: "genshin", name: "ImpactGenshin Image 7.2", provider: "原神", keywords: "Genshin Impact" },
  { id: "star-rail", name: "Star Rail Image", provider: "崩坏：星穹铁道", keywords: "崩铁 星铁 Honkai Star Rail" },
  { id: "zenless", name: "Zenless Image", provider: "绝区零", keywords: "ZZZ Zenless Zone Zero" },
  { id: "craftmine", name: "CraftMine Image 26.4", provider: "CraftMine", keywords: "群友命名", note: "群友命名" },
];
