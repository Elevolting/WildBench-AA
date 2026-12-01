import sourceData from "./official-model-library-data.json";
import type { ModelPreset } from "./model-preset-entries";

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

export const OFFICIAL_MODEL_LIBRARY = {
  language: sourceData.language.map(modelFromSource),
  image: sourceData.image.map(modelFromSource),
  anime: sourceData.anime.map(modelFromSource),
  video: sourceData.video.map(modelFromSource),
  speech: sourceData.speech.map(modelFromSource),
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
