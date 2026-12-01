import { formatModelLabel, splitModelLabel } from "./model-label";
import type { ModelIdentity, ModelPreset } from "./model-preset-entries";

const publisherLabels: Readonly<Record<string, string>> = {
  google: "Google",
  deepmind: "Google DeepMind",
  "google deepmind": "Google DeepMind",
  openai: "OpenAI",
  "meta-llama": "Meta",
  meta: "Meta",
  mistralai: "Mistral AI",
  mistral: "Mistral AI",
  "mistral ai": "Mistral AI",
  microsoft: "Microsoft AI",
  "microsoft ai": "Microsoft AI",
  anthropic: "Anthropic",
  qwen: "Qwen",
  deepseek: "DeepSeek",
  "deepseek-ai": "DeepSeek",
  "black-forest-labs": "Black Forest Labs",
  "black forest labs": "Black Forest Labs",
  nvidia: "NVIDIA",
  "swe-agent": "SWE-agent",
};

function preset(model: ModelIdentity): ModelPreset | undefined {
  return "id" in model && typeof model.id === "string" ? model as ModelPreset : undefined;
}

export function catalogPublisherLabel(model: ModelIdentity): string {
  if (preset(model)?.id.startsWith("custom:")) return model.provider;
  const key = model.provider.trim().toLowerCase();
  return Object.hasOwn(publisherLabels, key) ? publisherLabels[key] : model.provider;
}

function sameDisplayIdentity(left: string, right: string): boolean {
  const normalize = (name: string) => name.trim().toLowerCase().replace(/[ -]+/g, "");
  return normalize(left) === normalize(right);
}

const geminiQualifiers: Readonly<Record<string, string>> = {
  argon: "Argon", carbon: "Carbon", hydrogen: "Hydrogen", neon: "Neon",
  pro: "Pro", flash: "Flash", lite: "Lite", ultra: "Ultra", nano: "Nano",
  preview: "Preview", experimental: "Experimental", exp: "Exp",
  image: "Image", tts: "TTS", native: "Native", audio: "Audio", live: "Live",
  embedding: "Embedding", "001": "001", "002": "002",
};

const gptEditions: Readonly<Record<string, string>> = {
  astra: "Astra", sol: "Sol", terra: "Terra", luna: "Luna",
  pro: "Pro", instant: "Instant", turbo: "Turbo",
  mini: "mini", nano: "nano",
};

function geminiQualifier(token: string): string | undefined {
  const key = token.toLowerCase();
  if (Object.hasOwn(geminiQualifiers, key)) return geminiQualifiers[key];
  if (/^\d+$/.test(token)) return token;
}

function vendorName(name: string, publisher: string): string {
  if (publisher === "Google" || publisher === "Google DeepMind") {
    const gemini = /^gemini[ -](\d+(?:\.\d+)?)([ -][a-z\d -]+)?$/i.exec(name);
    if (gemini) {
      const qualifiers = (gemini[2] ?? "").trim().split(/[ -]+/).filter(Boolean).map(geminiQualifier);
      if (qualifiers.every(Boolean)) {
        return ["Gemini", gemini[1], ...qualifiers].join(" ");
      }
    }
    const gemma = /^gemma[ -](?:(\d+(?:\.\d+)?)[ -])?(e?\d+(?:\.\d+)?b)(?:[ -](it|pt))?$/i.exec(name);
    if (gemma) return ["Gemma", gemma[1], gemma[2].toUpperCase(), gemma[3]?.toUpperCase()].filter(Boolean).join(" ");
  }
  if (publisher === "OpenAI" || publisher === "openai-community") {
    const gpt = /^gpt[ -](\d+(?:\.\d+)?o?)[ -]([a-z]+)(?:[ -](pro))?$/i.exec(name);
    const edition = gpt?.[2].toLowerCase();
    if (gpt && edition && Object.hasOwn(gptEditions, edition)) {
      return ["GPT-" + gpt[1].toLowerCase(), gptEditions[edition], gpt[3] ? "Pro" : undefined].filter(Boolean).join(" ");
    }
    return name.replace(/^gpt(?=[ -]?\d)/i, "GPT");
  }
  if (publisher === "Qwen") return name.replace(/^qwen(?=\d)/i, "Qwen").replace(/(\d)b(?=-|$)/gi, "$1B");
  if (publisher === "Meta") return name.replace(/^llama(?=[ -]|\d)/i, "Llama").replace(/(\d)b(?=-|$)/gi, "$1B");
  if (publisher === "Mistral AI") return name.replace(/^mistral(?=[ -]|\d)/i, "Mistral").replace(/(\d)b(?=-|$)/gi, "$1B");
  if (publisher === "Anthropic") return name.replace(/^claude(?=[ -]|\d)/i, "Claude");
  if (publisher === "Black Forest Labs") return name.replace(/^flux(?=[. -]|\d)/i, "FLUX");
  if (publisher === "DeepSeek") return name.replace(/^deepseek-ocr(?=$|[- ])/i, "DeepSeek-OCR");
  return name;
}

export function catalogDisplayName(model: ModelIdentity): string {
  const card = preset(model);
  if (card?.id.startsWith("custom:")) return model.name;
  const { name, effort } = splitModelLabel(model.name);
  const release = card?.references?.releases?.find(item =>
    item.details?.sourceKind === "first-party"
    && catalogPublisherLabel(item) === catalogPublisherLabel(model)
    && sameDisplayIdentity(item.name, name));
  const label = vendorName(release?.name ?? name, catalogPublisherLabel(model));
  return label === name ? model.name : formatModelLabel(label, effort);
}
