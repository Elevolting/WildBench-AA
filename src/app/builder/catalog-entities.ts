import { HISTORICAL_MODEL_CARDS } from "./historical-model-library";
import { MODEL_RELEASE_HISTORY } from "./model-release-history";
import { groupReasoningModels } from "./model-effort-families";
import type { ModelIdentity, ModelPreset } from "./model-preset-entries";
import { OMNIDOC_MODEL_CARDS, omniDocModelKey } from "./omnidoc-library";
import { openRouterModelGroups } from "./openrouter-directory";

export interface ModelCategory {
  id: string;
  label: string;
  models: readonly ModelPreset[];
}

interface CatalogEntity {
  category: string;
  model: ModelPreset;
}

const publisherAliases: Readonly<Record<string, string>> = {
  metallama: "meta", googledeepmind: "google", deepmind: "google",
  deepseekai: "deepseek", zaiorg: "zai", zhipuai: "zai", spacexai: "xai",
  mistralai: "mistral", qwenlm: "qwen", paddlepaddle: "baidu",
  moonshot: "moonshotai", kimi: "moonshotai", tencentyoutulab: "tencent",
  microsoftai: "microsoft", bytedanceseed: "bytedance", ai2: "allenai",
};

const modelNameAliases: Readonly<Partial<Record<string, string>>> = {
  "minimax:minimaxh3": "h3",
  "elevenlabs:elevenlabsv3": "elevenv3",
};

function normalized(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase().replace(/[\s._-]+/g, "");
}

function modelKey({ name, provider }: ModelIdentity): string {
  const label = name.normalize("NFKC").trim().toLowerCase();
  const normalizedPublisher = normalized(provider);
  const publisher = /^(?:alibaba|alibabacloud)$/.test(normalizedPublisher) && /^qwen[ -]?(?:3\.[5-8]|4)\b/.test(label)
    ? "qwen"
    : normalizedPublisher;
  const officialName = publisher === "anthropic"
    ? label.replace(/^claude[ -]+(\d+(?:\.\d+)?)[ -]+(opus|sonnet|haiku)\b/, "claude $2 $1")
    : label;
  const modelName = officialName
    .replace(/[\s_-]+|(?<!\d)\.|\.(?!\d)/g, "");
  return JSON.stringify([Object.hasOwn(publisherAliases, publisher) ? publisherAliases[publisher] : publisher, modelNameAliases[`${publisher}:${modelName}`] ?? modelName]);
}

function normalizeHuggingFaceLocator(locator: string): string {
  return locator.toLowerCase().replace(/^meta-llama\/meta-llama-/, "meta-llama/llama-");
}

function huggingFaceLocator(model: ModelPreset): string | undefined {
  const url = model.details?.sourceUrl ?? "";
  const match = /^https:\/\/huggingface\.co\/([^/?#]+\/[^/?#]+)(?:\/([^?#]+))?/i.exec(url);
  if (!match || /^(?:spaces|datasets|collections)\//i.test(match[1])) return;
  const file = /^(?:blob|resolve)\/[^/]+\/(.+)$/i.exec(match[2] ?? "")?.[1];
  return normalizeHuggingFaceLocator(file && !/^README\.md$/i.test(file) ? match[1] + "/" + file : match[1]);
}

const hfArtifactOwners = new Set(["openai", "qwen", "meta-llama", "deepseek-ai", "mistralai"]);
function releaseRepo(model: ModelPreset): string | undefined {
  const artifact = model.details?.version?.split(" / ")[0];
  if (artifact && /^[\w.-]+\/[\w.-]+$/.test(artifact) && hfArtifactOwners.has(artifact.split("/")[0].toLowerCase())) {
    return normalizeHuggingFaceLocator(artifact);
  }
}

function modelCapability({ name }: ModelIdentity): string {
  if (/(?:^|[-_. ])(?:ocr|ocrverse)(?:$|[-_. \d])|(?:paddleocr|mineru|monkeyocr|hunyuanocr|olmocr|docling)/i.test(name)) return "document";
  if (/(?:^|[-_. ])(?:embeddings?|rerankers?|rerank)(?:$|[-_. \d])|^(?:bge-|e5-|gte-)/i.test(name)) return "embedding";
  if (/(?:^|[-_. ])(?:tts|asr|whisper)(?:$|[-_. \d])/i.test(name)) return "speech";
  if (/^(?:stable[- ]diffusion|sdxl|flux[. -]|imagen|dall[-· ]?e)/i.test(name)) return "image";
  if (/^(?:veo(?:$|[\s.-])|sora(?:$|[\s.-])|wan(?:2|[ .-]2)|hunyuanvideo)/i.test(name)) return "video";
  if (/codellama|codegemma|codestral|starcoder|deepseek[- ]coder|[-_. ]coder(?:$|[-_. \d])|gpt[- ]?\d[^ ]*[- ]codex/i.test(name)) return "coding-model";
  return "language";
}

const modelCategoryIds: ReadonlySet<string> = new Set([
  "language", "coding-model", "document", "document-tools", "image", "video", "speech", "anime", "embedding", "structured",
]);

// These release-only rows describe availability or a second channel for an existing model.
const releaseTargets: Readonly<Record<string, string>> = {
  "GPT-3.5 · ChatGPT 研究预览": "GPT-3.5",
  "GPT-4 API GA": "GPT-4",
  "GPT-5.1 API": "GPT-5.1",
};

function searchable(left: ModelPreset, right: ModelPreset): string {
  return [...new Set([left.keywords, right.name, right.provider, right.keywords].filter(Boolean))].join(" ");
}

function mergeReference(model: ModelPreset, source: ModelPreset, references: NonNullable<ModelPreset["references"]>): ModelPreset {
  return {
    ...model,
    keywords: searchable(model, source),
    references: { ...model.references, ...references },
  };
}

function capability(category: string, model: ModelPreset): string {
  return category === "language" ? modelCapability(model) : category;
}

function byLabel(left: ModelPreset, right: ModelPreset): number {
  return left.name.localeCompare(right.name, "zh-Hans") || left.provider.localeCompare(right.provider, "zh-Hans");
}

export function assembleObjectCategories(categories: readonly ModelCategory[]): readonly ModelCategory[] {
  const entities: CatalogEntity[] = [];
  const byId = new Map<string, CatalogEntity>();
  const byName = new Map<string, CatalogEntity>();
  const byLocator = new Map<string, Set<CatalogEntity>>();
  const byReleaseIdentifier = new Map<string, CatalogEntity>();
  const byOmniDoc = new Map<string, CatalogEntity>();
  // This family was introduced as six dated observed configurations, with no
  // selectable base. Its verified release event is metadata, not a seventh
  // participant or a reason to replace the existing effort-family ID.
  const familyReleases = new Map<string,ModelPreset>();

  function getByName(model: ModelPreset, locator: string | undefined): CatalogEntity | undefined {
    const match = byName.get(modelKey(model));
    const matchedLocator = match && huggingFaceLocator(match.model);
    if (locator && matchedLocator && locator !== matchedLocator) return;
    return match;
  }

  function add(category: string, model: ModelPreset, locator: string | undefined): CatalogEntity {
    const item: CatalogEntity = { category, model };
    entities.push(item);
    byId.set(model.id, item);
    if (modelCategoryIds.has(category)) {
      byName.set(modelKey(model), item);
      if (locator) assignLocator(locator, item);
      const omniKey = omniDocModelKey(model);
      if (omniKey && !byOmniDoc.has(omniKey)) byOmniDoc.set(omniKey, item);
    }
    return item;
  }

  function assignLocator(locator: string, item: CatalogEntity) {
    const matches = byLocator.get(locator) ?? new Set<CatalogEntity>();
    matches.add(item);
    byLocator.set(locator, matches);
  }

  function findModel(model: ModelPreset, locator: string | undefined): CatalogEntity | undefined {
    const nameMatch = getByName(model, locator);
    if (nameMatch) return nameMatch;
    const repoMatches = locator ? byLocator.get(locator) : undefined;
    if (repoMatches?.size === 1) return repoMatches.values().next().value;
  }

  // Curated identities take precedence. Explicit categories are assigned before general language rows.
  const explicit = categories.filter(category => category.id !== "language");
  const general = categories.filter(category => category.id === "language");
  for (const category of [...explicit, ...general]) {
    for (const model of category.models) {
      const locator = huggingFaceLocator(model);
      const previous = byId.get(model.id) ?? (modelCategoryIds.has(category.id) ? getByName(model, locator) : undefined);
      if (previous) {
        previous.model = {
          ...previous.model,
          details: previous.model.details ?? model.details,
          timelineDate: previous.model.timelineDate ?? model.timelineDate,
          keywords: searchable(previous.model, model),
        };
        if (locator) assignLocator(locator, previous);
      } else {
        add(capability(category.id, model), model, locator);
      }
    }
  }

  for (const record of MODEL_RELEASE_HISTORY) {
    if (record.id === "release:OpenAI:GPT-6.3 Astra") {
      familyReleases.set("effort-family:openai/gpt 6.3 astra",record);
      continue;
    }
    if (record.id === "release:Meta:Muse Wonder Full") {
      // Full is a separate subscription service; the existing observed Max
      // configuration is not proof of a selectable base or ordinary API route.
      familyReleases.set("effort-family:meta/muse wonder full",record);
      continue;
    }
    const name = Object.hasOwn(releaseTargets, record.name) ? releaseTargets[record.name] : record.name;
    const locator = releaseRepo(record);
    const model = { ...record, name, id: `${record.provider}:${name}` };
    const existing = findModel(model, locator);
    if (!existing && record.name === "GPT-4 API GA") continue;
    const entity = existing ?? add(modelCapability(model), model, locator);
    entity.model = {
      ...mergeReference(entity.model, record, { releases: [...(entity.model.references?.releases ?? []), record] }),
      timelineDate: entity.model.timelineDate ?? record.timelineDate,
      details: entity.model.details ?? record.details,
    };
    if (locator) assignLocator(locator, entity);
    const artifact = record.details?.version;
    if (artifact && /^[a-z][\w.-]*-\d{4,}(?:-\d{2}-\d{2})?$/i.test(artifact)) {
      byReleaseIdentifier.set(modelKey({ provider: record.provider, name: artifact }), entity);
    }
  }

  for (const record of OMNIDOC_MODEL_CARDS) {
    const method = record.details?.facts?.find(({ label }) => label === "榜单方法类型")?.value;
    const category = method === "通用视觉语言模型" ? "language" : method === "文档解析流水线" ? "document-tools" : "document";
    const key = omniDocModelKey(record);
    const locator = huggingFaceLocator(record);
    const match = (key ? byOmniDoc.get(key) : undefined) ?? findModel(record, locator);
    const model = { ...record, id: `${record.provider}:${record.name}` };
    const entity = match ?? add(category, model, locator);
    entity.model = mergeReference(entity.model, record, { omniDoc: record });
    if (locator) assignLocator(locator, entity);
  }

  for (const record of HISTORICAL_MODEL_CARDS) {
    const locator = huggingFaceLocator(record);
    const match = findModel(record, locator);
    // A different HF repo is independently evaluated even when labels normalize identically.
    const existingRepo = match?.model.references?.historical;
    const entity = match && (!existingRepo || huggingFaceLocator(existingRepo) === locator)
      ? match
      : add(modelCapability(record), record, locator);
    entity.model = mergeReference(entity.model, record, { historical: record });
    if (locator) assignLocator(locator, entity);
  }

  for (const { model, category, endpoints, repo } of openRouterModelGroups) {
    const locator = repo ? normalizeHuggingFaceLocator(repo) : huggingFaceLocator(model);
    const identifier = model.id.split("/")[1];
    const releaseMatch = identifier ? byReleaseIdentifier.get(modelKey({ provider: model.provider, name: identifier })) : undefined;
    const entity = findModel(model, locator) ?? releaseMatch ?? add(capability(category, model), model, locator);
    const records = new Map((entity.model.references?.endpoints ?? []).map(endpoint => [endpoint.id, endpoint]));
    for (const endpoint of endpoints) records.set(endpoint.id, endpoint);
    entity.model = mergeReference(entity.model, model, { endpoints: [...records.values()] });
  }

  const cards = new Map(categories.map(category => [category.id, [] as ModelPreset[]]));
  for (const { category, model } of entities) {
    const entries = cards.get(category);
    if (!entries) throw new Error(`Unknown object category: ${category}`);
    entries.push(model);
  }
  return categories.map(category => ({
    ...category,
    models: modelCategoryIds.has(category.id)
      ? groupReasoningModels((cards.get(category.id) ?? []).sort(byLabel), modelKey).map(model=>{
        const release=familyReleases.get(model.id);
        if(!release||!model.family||model.family.base)return model;
        const {purpose,description,sourceKind,sourceUrl,facts,relatedSources}=release.details??{};
        return {...model,timelineDate:release.timelineDate,
          details:{purpose,description,sourceKind,sourceUrl,facts,relatedSources},
          references:{...model.references,releases:[...model.references?.releases??[],release]},
          keywords:searchable(model,release),
        };
      })
      : (cards.get(category.id) ?? []).sort(byLabel),
  }));
}
