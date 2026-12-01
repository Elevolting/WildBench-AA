import sourceData from "./official-model-library-data.json";
import type { ModelPreset } from "./model-preset-entries";
import { officialModelDetails } from "./published-model-details";

// Snapshot fields come from the Hub model-info API and the named config file at each pinned revision.
interface OfficialModelSource {
  provider: string;
  repo: string;
  revision: string;
  repoCreated?: string;
  task?: string;
  purpose?: string;
  aliases?: string;
  license?: string;
  library?: string;
  architecture?: string;
  maxPosition?: number;
  embeddingDimension?: number;
  safetensorElements?: number;
  languages?: string[];
  config?: string;
}

const TASK_LABELS: Readonly<Record<string, string>> = {
  "text-generation": "文本生成",
  "image-text-to-text": "图文理解与文本生成",
  "image-to-text": "从图像生成文本",
  "text-to-image": "文生图",
  "image-to-image": "图像到图像",
  "text-to-video": "文生视频",
  "image-to-video": "图生视频",
  "image-text-to-video": "图文条件视频生成",
  "video-to-video": "视频到视频",
  "automatic-speech-recognition": "语音识别",
  "text-to-speech": "文本转语音",
  "audio-to-audio": "音频到音频",
  "feature-extraction": "特征提取",
  "sentence-similarity": "句向量与相似度",
  "text-classification": "文本分类",
  "text-ranking": "检索结果重排序",
  "visual-document-retrieval": "视觉文档检索",
  "image-classification": "图像分类",
  "image-segmentation": "图像分割",
  "object-detection": "目标检测",
  "token-classification": "词元分类",
  "document-question-answering": "文档问答",
};

const NUMBER = new Intl.NumberFormat("zh-Hans");

function modelFromSource(source: OfficialModelSource): ModelPreset {
  const { repo, revision, repoCreated, provider, task, license, library, architecture, maxPosition, embeddingDimension, safetensorElements, languages, config } = source;
  const name = repo.slice(repo.indexOf("/") + 1);
  const sourceUrl = `https://huggingface.co/${repo}/tree/${revision}`;
  const purpose = source.purpose ?? (task ? TASK_LABELS[task] ?? task : undefined);
  const facts = [
    { label: "Hugging Face 仓库创建日期（UTC）", value: repoCreated },
    { label: "架构 / 管线", value: architecture },
    { label: "位置配置上限", value: maxPosition ? `${NUMBER.format(maxPosition)} tokens` : undefined },
    { label: "向量维度", value: embeddingDimension ? NUMBER.format(embeddingDimension) : undefined },
    { label: "Safetensors 登记元素数", value: safetensorElements ? NUMBER.format(safetensorElements) : undefined },
    { label: "许可证", value: license },
    { label: "运行库", value: library },
    { label: "语言标签", value: languages?.join("、") },
    { label: "配置文件", value: config },
  ].filter((fact): fact is { label: string; value: string } => Boolean(fact.value));
  return {
    id: `${provider}:${name}`,
    name,
    provider,
    keywords: [repo, source.aliases, purpose, architecture, license].filter(Boolean).join(" "),
    timelineDate: repoCreated ? { value: repoCreated, kind: "repository" } : undefined,
    details: {
      version: name,
      purpose,
      sourceKind: "first-party",
      sourceUrl,
      facts,
      relatedSources: repoCreated ? [{ label: "Hugging Face 仓库元数据", url: `https://huggingface.co/api/models/${repo}?expand%5B%5D=createdAt` }] : undefined,
    },
  };
}

const OFFICIAL_AUDIO_MODELS: readonly ModelPreset[] = [
  { id: "OpenMOSS:MOSS-TTS", name: "MOSS-TTS", provider: "OpenMOSS", keywords: "MOSS MOSS-TTS OpenMOSS 复旦 开源 语音合成 TTS",
    details: officialModelDetails("MOSS-TTS", "开源语音合成", "OpenMOSS 团队发布的开源语音合成模型。", "https://github.com/OpenMOSS") },
  { id: "OpenMOSS:MOSS-TTSD", name: "MOSS-TTSD", provider: "OpenMOSS", keywords: "MOSS MOSS-TTSD OpenMOSS 复旦 播客 对话 语音合成 TTS",
    details: officialModelDetails("MOSS-TTSD", "双人对话与播客语音合成", "OpenMOSS 团队发布的开源长文本双人对话与播客语音合成模型。", "https://github.com/OpenMOSS/MOSS-TTSD") },
  { id: "GPT-SoVITS:GPT-SoVITS v2", name: "GPT-SoVITS v2", provider: "GPT-SoVITS", keywords: "GPT-SoVITS v2 开源 语音合成 TTS",
    details: officialModelDetails("GPT-SoVITS v2", "语音合成", "GPT-SoVITS 项目的语音合成模型。", "https://github.com/RVC-Boss/GPT-SoVITS") },
  { id: "GPT-SoVITS:GPT-SoVITS v3", name: "GPT-SoVITS v3", provider: "GPT-SoVITS", keywords: "GPT-SoVITS v3 开源 语音合成 TTS",
    details: officialModelDetails("GPT-SoVITS v3", "语音合成", "GPT-SoVITS 项目的语音合成模型。", "https://github.com/RVC-Boss/GPT-SoVITS") },
  { id: "GPT-SoVITS:GPT-SoVITS v4", name: "GPT-SoVITS v4", provider: "GPT-SoVITS", keywords: "GPT-SoVITS v4 开源 语音合成 TTS",
    details: officialModelDetails("GPT-SoVITS v4", "语音合成", "GPT-SoVITS 项目的语音合成模型。", "https://github.com/RVC-Boss/GPT-SoVITS") },
  { id: "F5-TTS:F5-TTS", name: "F5-TTS", provider: "F5-TTS", keywords: "F5-TTS 开源 语音合成 TTS",
    details: officialModelDetails("F5-TTS", "语音合成", "F5-TTS 项目的语音合成模型。", "https://github.com/SWivid/F5-TTS") },
  { id: "ChatTTS:ChatTTS", name: "ChatTTS", provider: "ChatTTS", keywords: "ChatTTS 开源 语音合成 TTS",
    details: officialModelDetails("ChatTTS", "语音合成", "ChatTTS 项目的语音合成模型。", "https://github.com/2noise/ChatTTS") },
  { id: "Kokoro:Kokoro-82M", name: "Kokoro-82M", provider: "Kokoro", keywords: "Kokoro-82M 开源 语音合成 TTS",
    details: officialModelDetails("Kokoro-82M", "语音合成", "Kokoro 项目的语音合成模型。", "https://huggingface.co/hexgrad/Kokoro-82M") },
  { id: "Suno:Suno v4", name: "Suno v4", provider: "Suno", keywords: "Suno v4 Suno 音频生成",
    details: officialModelDetails("Suno v4", "音频生成", "Suno 发布的音频生成模型。", "https://suno.com/blog/v4") },
  { id: "Suno:Suno v4.5", name: "Suno v4.5", provider: "Suno", keywords: "Suno v4.5 Suno 音频生成",
    details: officialModelDetails("Suno v4.5", "音频生成", "Suno 发布的音频生成模型。", "https://suno.com/release-notes/v4-5-levels-up-creativity") },
  { id: "Suno:Suno v5", name: "Suno v5", provider: "Suno", keywords: "Suno v5 Suno 音频生成",
    details: officialModelDetails("Suno v5", "音频生成", "Suno 发布的音频生成模型。", "https://suno.com/release-notes/introducing-v5-the-world-s-best-music-model") },
  { id: "Udio:Udio v1.5", name: "Udio v1.5", provider: "Udio", keywords: "Udio v1.5 Udio 音频生成",
    details: officialModelDetails("Udio v1.5", "音频生成", "Udio 发布的音频生成模型。", "https://www.udio.com/blog/introducing-v1-5") },
  { id: "OpenAI:TTS-1", name: "TTS-1", provider: "OpenAI", keywords: "TTS-1 OpenAI 音频生成",
    details: officialModelDetails("TTS-1", "音频生成", "OpenAI 发布的音频生成模型。", "https://developers.openai.com/api/docs/guides/text-to-speech") },
  { id: "OpenAI:TTS-1 HD", name: "TTS-1 HD", provider: "OpenAI", keywords: "TTS-1 HD OpenAI 音频生成",
    details: officialModelDetails("TTS-1 HD", "音频生成", "OpenAI 发布的音频生成模型。", "https://developers.openai.com/api/docs/guides/text-to-speech") },
  { id: "OpenAI:GPT-4o Mini TTS", name: "GPT-4o Mini TTS", provider: "OpenAI", keywords: "GPT-4o Mini TTS OpenAI 音频生成",
    details: officialModelDetails("GPT-4o Mini TTS", "音频生成", "OpenAI 发布的音频生成模型。", "https://developers.openai.com/api/docs/guides/text-to-speech") },
  { id: "Alibaba:CosyVoice 3", name: "CosyVoice 3", provider: "Alibaba", keywords: "CosyVoice 3 Alibaba 音频生成",
    details: officialModelDetails("CosyVoice 3", "音频生成", "Alibaba 发布的音频生成模型。", "https://github.com/FunAudioLLM/CosyVoice") },
  { id: "MiniMax:Music 1.5", name: "Music 1.5", provider: "MiniMax", keywords: "Music 1.5 MiniMax 音频生成",
    details: officialModelDetails("Music 1.5", "音频生成", "MiniMax 发布的音频生成模型。", "https://www.minimax.io/news/minimax-music-15") },
  { id: "MiniMax:Speech 02 HD", name: "Speech 02 HD", provider: "MiniMax", keywords: "Speech 02 HD MiniMax 音频生成",
    details: officialModelDetails("Speech 02 HD", "音频生成", "MiniMax 发布的音频生成模型。", "https://www.minimax.io/news/speech-02-series") },
];

export const OFFICIAL_MODEL_LIBRARY = {
  language: sourceData.language.map(modelFromSource),
  image: sourceData.image.map(modelFromSource),
  anime: sourceData.anime.map(modelFromSource),
  video: sourceData.video.map(modelFromSource),
  speech: [...sourceData.speech.map(modelFromSource), ...OFFICIAL_AUDIO_MODELS],
  document: sourceData.document.map(modelFromSource),
  embedding: sourceData.embedding.map(modelFromSource),
};

function modelRepo(model: ModelPreset): string | undefined {
  return /^https:\/\/huggingface\.co\/([^/]+\/[^/?#]+)/i.exec(model.details?.sourceUrl ?? "")?.[1].toLowerCase();
}

export function withOfficialModelFacts(existing: readonly ModelPreset[], official: readonly ModelPreset[]): ModelPreset[] {
  const byRepo = new Map(official.map(model => [modelRepo(model), model]));
  const matched = new Set<string>();
  const enriched = existing.map(model => {
    const source = model.details;
    const match = source && byRepo.get(modelRepo(model));
    if (!source || !match?.details || matched.has(match.id)) return model;
    matched.add(match.id);
    return {
      ...model,
      timelineDate: model.timelineDate ?? match.timelineDate,
      keywords: [model.keywords, match.keywords].filter(Boolean).join(" "),
      details: { ...match.details, ...source, sourceUrl: match.details.sourceUrl, facts: match.details.facts },
    };
  });
  return [...enriched, ...official.filter(model => !matched.has(model.id))];
}
