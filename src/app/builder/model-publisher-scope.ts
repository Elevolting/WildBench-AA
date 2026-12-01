import { COMPANY_POSTTRAINED_MODELS, COMPANY_POSTTRAINED_LANGUAGE_MODELS } from "./company-posttrained-models";
import type { ModelIdentity, ModelPreset } from "./model-preset-entries";

export type PublisherScope = "vendors" | "posttrained" | "all";

// Match the issuer of the released checkpoint. A base-model name cannot establish authorship.
const issuers = new Set([
  "OpenAI", "Anthropic", "Google", "Google DeepMind", "DeepMind", "Meta", "meta-llama", "facebook",
  "Qwen", "Alibaba", "Alibaba Cloud", "QwenLM", "Tongyi-MAI", "Wan-AI", "Microsoft", "Microsoft AI",
  "NVIDIA", "DeepSeek", "deepseek-ai", "Mistral", "mistralai", "Moonshot AI", "moonshotai", "Kimi",
  "Cognition", "Thinking Machines", "Thinking Machines Lab", "xAI", "x-ai", "SpaceXAI",
  "Z AI", "zhipuai", "zai-org", "Baidu", "PaddlePaddle", "Tencent", "TencentARC", "Tencent Youtu Lab",
  "ByteDance", "ByteDance Seed", "Amazon", "Amazon Nova", "AWS", "Apple", "IBM", "ibm-granite",
  "Cohere", "CohereForAI", "AI21 Labs", "MiniMax", "StepFun", "Xiaomi", "InclusionAI", "01.AI", "01-ai",
  "Databricks", "Snowflake", "Naver", "LG AI Research", "LGAI-EXAONE", "Hugging Face", "HuggingFaceH4", "HuggingFaceTB",
  "Black Forest Labs", "black-forest-labs", "Stability AI", "stabilityai", "Lightricks", "Krea", "PixAI", "NovelAI", "Anlatan",
  "Kuaishou", "KlingAI", "Runway", "Midjourney", "Ideogram", "Reve", "Adobe", "Recraft", "Bilibili", "RedNote",
  "ElevenLabs", "Fish Audio", "Deepgram", "AssemblyAI", "Speechmatics", "LightOn", "Jina AI", "Voyage AI",
  "Perplexity", "Poolside", "Particle AI", "Magic", "Upstage", "AI2", "AllenAI", "Neural Magic",
  "Datalab", "Nanonets", "LlamaIndex", "Sand.ai", "Reflection", "Together AI", "Nous Research", "Arcee AI",
].map(name => name.toLowerCase().replace(/[\s_-]+/g, "")));

const companyTrains = new Set([...COMPANY_POSTTRAINED_MODELS, ...COMPANY_POSTTRAINED_LANGUAGE_MODELS]
  .map(model => model.provider.toLowerCase() + "/" + model.name.toLowerCase()));

export function isCompanyPostTraining(model: ModelIdentity): boolean {
  return companyTrains.has(model.provider.toLowerCase() + "/" + model.name.toLowerCase())
    || (/^deepseek(?:-ai)?$/i.test(model.provider) && /^deepseek-r1-distill-(qwen|llama)-/i.test(model.name));
}

export function isVendorModel(model: ModelPreset): boolean {
  if (isCompanyPostTraining(model)) return true;
  if (model.provider.toLowerCase() === "openai-community") return /^gpt2(?:-medium|-large|-xl)?$/i.test(model.name);
  return issuers.has(model.provider.trim().toLowerCase().replace(/[\s_-]+/g, ""));
}
