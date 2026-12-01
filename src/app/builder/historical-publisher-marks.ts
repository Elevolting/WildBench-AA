import historicalResults from "./historical-model-library-data.json";
import publisherProfiles from "./historical-publisher-profiles.json";
import type { ModelIdentity } from "./model-preset-entries";
import { providerBrand } from "./model-ranking";

interface HistoricalPublisherMark {
  mark: string;
  logo: string;
  color?: string;
  sourceOnly?: true;
}

// These Hub organizations are the listed companies or their identified model teams.
const catalogPublishers = new Map<string, string>([
  ["huggingfacetb", "Hugging Face"],
  ["huggingfaceh4", "Hugging Face"],
  ["internlm", "InternLM"],
  ["liquidai", "Liquid AI"],
  ["rekaai", "Reka AI"],
  ["sakana", "Sakana AI"],
  ["zai-org", "Z AI"],
  ["01-ai", "01.AI"],
  ["aidc-ai", "Alibaba"],
  ["ai21labs", "AI21 Labs"],
  ["arcee-ai", "Arcee AI"],
  ["aws-prototyping", "AWS"],
  ["cohereforai", "Cohere"],
  ["deepseek-ai", "DeepSeek"],
  ["facebook", "Meta"],
  ["ibm-granite", "IBM"],
  ["lgai-exaone", "LG AI Research"],
  ["meta-llama", "Meta"],
  ["microsoft", "Microsoft AI"],
  ["mistralai", "Mistral"],
  ["netease-youdao", "NetEase Youdao"],
  ["nousresearch", "Nous Research"],
  ["primeintellect", "Prime Intellect"],
  ["stabilityai", "Stability AI"],
  ["tencentarc", "Tencent"],
  ["thudm", "Tsinghua THUDM"],
  ["tiiuae", "TII"],
  ["togethercomputer", "Together AI"],
]);

const profiles = new Map<string, { label: string; file: string }>(Object.entries(publisherProfiles));
const historicalRepos = new Set(historicalResults.map(({ repo }) => repo.toLowerCase()));

function catalogMark(mark: string): HistoricalPublisherMark | null {
  const { logo, color } = providerBrand(mark);
  return logo ? { mark, logo, color } : null;
}

function profileMark(publisher: string): HistoricalPublisherMark | null {
  const profile = profiles.get(publisher);
  return profile ? { mark: profile.label, logo: `/img/builder-providers/historical/${profile.file}` } : null;
}

export function historicalPublisherMark(model: ModelIdentity): HistoricalPublisherMark | null {
  const publisher = model.provider.trim().toLowerCase();
  const modelName = model.name.trim().toLowerCase();
  // The Hub account is maintained by Hugging Face. These four checkpoints are by OpenAI.
  if (publisher === "openai-community" && /^gpt2(?:-medium|-large|-xl)?$/.test(modelName)) {
    return catalogMark("OpenAI");
  }
  if (publisher === "google" && /^(?:gemma|codegemma|recurrentgemma)-/.test(modelName)) {
    return catalogMark("Gemma");
  }
  // The original Dolphin checkpoints now live in the project's dphn organization.
  if (publisher === "cognitivecomputations" && /^dolphin(?:-|\d)/.test(modelName)) {
    return profileMark("dphn");
  }
  // The main EpisteLabs profile links to EpistemeAI2 as its second model account.
  if (publisher === "epistemeai2") return profileMark("epistemeai");

  const catalogPublisher = catalogPublishers.get(publisher);
  const publisherMark = catalogPublisher ? catalogMark(catalogPublisher) : profileMark(publisher);
  if (publisherMark) return publisherMark;

  // A source mark belongs to a repository in this snapshot, with its exact publisher and model name.
  if (!historicalRepos.has(`${publisher}/${modelName}`) || providerBrand(model.provider).logo) return null;

  const source = catalogMark("Hugging Face");
  return source ? { mark: source.mark, logo: source.logo, sourceOnly: true } : null;
}
