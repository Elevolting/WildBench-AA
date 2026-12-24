import { COMPANY_POSTTRAINED_MODELS, COMPANY_POSTTRAINED_LANGUAGE_MODELS } from "./company-posttrained-models";
import type { ModelIdentity, ModelPreset } from "./model-preset-entries";

export type PublisherScope = "vendors" | "posttrained" | "all";

// Match the issuer of the released checkpoint. A base-model name cannot establish authorship.
const issuers = new Set([
  "Gumloop", "GCP Vertex AI", "Magnific", "River", "SAP AI Core", "Tabbit", "DeepAI Code", "MoBook", "Accio", "MagiCrew", "MonkeyCode", "七牛云 MaaS", "Reasonix Studio", "Deepzora", "Bub", "PinK", "WispTerm", "CiteBox", "Wisp Science", "Kaku", "Vetta", "zycode", "MeowCode", "Lorca", "ChatCut", "Pine", "UEBox", "天枢 Tianshu", "Finch", "Nowledge Mem",
  "Amazon Quick", "豆包工作", "Loomy", "OpenCode Zen", "千问办公", "书生·端砚", "TeleAgent", "Codar", "Type4Me", "Deva", "DS-Bot", "PiG", "MiniMax Design", "nanobot",
  "Crush", "Mistral Vibe", "MiMo Code", "DevEco Code", "StepCode", "AtomCode", "OpenClaw", "Hermes Agent", "Warp AI", "Cherry Studio", "Wave Terminal", "JoyCode", "LobsterAI", "Bailu AI", "Agnes AI", "MClaw", "iFlytek AStudio",
  "Goose", "Continue", "Amp", "Zed", "GitHub Copilot CLI", "Amazon Q Developer", "Meituan CatPaw", "Tuanjie Cowork", "Open Code Review", "Kimi Code",
  "Nano Banana", "Google Flow", "Google AI Studio", "GPT-SoVITS", "F5-TTS", "ChatTTS", "Kokoro", "RVC", "Kilo Code", "WorkBuddy", "ZCode", "CodeArts", "MiniMax Code", "AutoClaw", "Command Code", "Junie", "商汤小浣熊", "Pi", "Magpie",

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
  "BAAI", "TII", "tiiuae", "EleutherAI", "HeyGen", "InternLM", "internlm", "Liquid AI", "LiquidAI",
  "BigScience", "bigscience", "THUDM", "Tsinghua THUDM", "Baseten", "Sakana", "Sakana AI",
  "Institute of Foundation Models", "Intel", "Cloudflare", "LMSYS", "lmsys", "Reka AI", "rekaai",
  "OpenDataLab", "Laxhar Dream Lab", "AMD", "amd", "Nous", "Groq", "OpenBMB", "openbmb",
  "Skywork", "Kunlun", "Cartesia", "DeepGHS", "OpenMOSS", "NIBBLES", "WAI", "Anima",
  "ModelBest", "Shanghai AI Lab", "NetEase", "NetEase Youdao", "Meituan", "SenseTime", "iFlytek",
  "Baichuan", "RWKV", "Inflection", "Adept", "Prime Intellect", "LongCat", "Vidu", "Hailuo",
  "Niji", "CircleStone", "CircleStone Labs", "OnomaAI", "OnomaAI Research", "Illustrious", "Civitai",
  "Pika", "Luma AI", "PixVerse", "Suno", "Udio", "Smallest.ai", "OpenMMLab", "LAION", "World Labs", "Inference.net",
].map(name => name.toLowerCase().replace(/[\s_-]+/g, "")));

const companyTrains = new Set([...COMPANY_POSTTRAINED_MODELS, ...COMPANY_POSTTRAINED_LANGUAGE_MODELS]
  .map(model => model.provider.toLowerCase() + "/" + model.name.toLowerCase()));

export function isCompanyPostTraining(model: ModelIdentity): boolean {
  const provider = model.provider.normalize("NFKC").trim().toLowerCase();
  const name = model.name.normalize("NFKC").trim().toLowerCase();
  return companyTrains.has(provider + "/" + name)
    || (/^deepseek(?:-ai)?$/.test(provider) && /^deepseek-r1-distill-(qwen|llama)-/.test(name));
}

export function isVendorModel(model: ModelPreset): boolean {
  if (isCompanyPostTraining(model)) return true;
  const provider = model.provider.normalize("NFKC").trim().toLowerCase();
  if (provider === "openai-community") return /^gpt2(?:-medium|-large|-xl)?$/i.test(model.name.normalize("NFKC").trim());
  return issuers.has(provider.replace(/[\s_-]+/g, ""));
}
