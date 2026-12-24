import { getCustomProvider } from "./custom-logos";
import { splitModelLabel } from "../../shared/catalog/model-label";
import type { ModelIdentity } from "../../shared/catalog/model-preset-entries";
import { providerBrand } from "./model-ranking";
import { AGENT_PROJECT_CARDS } from "../../shared/catalog/published-model-details";
import { ADDITIONAL_AGENT_CARDS } from "../../shared/catalog/agent-library-entries";
import { historicalPublisherMark } from "./historical-publisher-marks";

const toolsByName = new Map([
  ...AGENT_PROJECT_CARDS, ...ADDITIONAL_AGENT_CARDS.filter(card => card.category !== "coding-model"),
  { name: "Devin Fusion CLI", provider: "Cognition" },
].map(tool => [tool.name.toLowerCase(), tool]));

function toolBrandName(name: string, provider: string): string | null {
  const entry = splitModelLabel(name).name.normalize("NFKC").split(/\s+[-+]\s+/, 1)[0].trim().replace(/\s+/g, " ").toLowerCase();
  const tool = toolsByName.get(entry === "codex cli" ? "codex" : entry);
  if (!tool) return null;
  const issuer = provider.normalize("NFKC").replace(/\s+/g, " ").toLowerCase();
  if (issuer === tool.provider.toLowerCase() || issuer === tool.name.toLowerCase()) return tool.name;
  return tool.name === "Gemini CLI" && (issuer === "google" || issuer === "gemini") ? tool.name : null;
}

function familyBrandName(name: string, provider: string): string | null {
  if (/^(?:google|google deepmind|gemini)$/i.test(provider)) {
    if (/^(?:gemma|codegemma|recurrentgemma)(?=$|[\s._-]|\d)/i.test(name)) return "Gemma";
    if (/^gemini(?=$|[\s._-]|\d)/i.test(name)) return "Gemini";
  }
  if (/^(?:alibaba|alibaba cloud|qwen)$/i.test(provider) && /^qwen(?=$|[\s._-]|\d)/i.test(name)) return "Qwen";
  if (/^(?:civitai|anima|circlestone(?: labs)?|onomaai(?: research)?|illustrious|wai)$/i.test(provider)
      && /^(?:anima(?=$|[\s._-]|\d)|wai(?=$|[\s._-]|\d)|illustrious(?=$|[\s._-]|\d))/i.test(name)) return "Civitai";
  if (/^(?:alibaba|qwen|tongyi[\s_-]*mai|wan(?:[\s_-]*ai)?)$/i.test(provider)
      && /^(?:z[\s_-]*image(?=$|[\s._-]|\d)|zit(?=$|[\s._-]|\d)|wan(?=$|[\s._-]|\d))/i.test(name)) return "Qwen";
  if (/^(?:lightricks|ltx)$/i.test(provider) && /^ltxv?(?=$|[\s._-]|\d)/i.test(name)) return "LTX";
  if (/^(?:anlatan|novelai|nai)$/i.test(provider)
      && /^(?:novel[\s_-]*ai|nai)(?=[\s._-]|\d|$)/i.test(name)) return "NovelAI";
  return null;
}

export function modelBrand(model: ModelIdentity) {
  const name = model.name.trim();
  const provider = model.provider.trim();
  const publisherBrand = providerBrand(provider);
  const publisherOverride = getCustomProvider(provider);
  const modelLogo = getCustomProvider(name)?.logo;
  const family = toolBrandName(name, provider) ?? familyBrandName(name, provider);
  const history = family ? null : historicalPublisherMark(model);
  const familyBrand = family ? providerBrand(family) : null;
  const brandedFamily = family && (familyBrand?.logo || getCustomProvider(family)) ? family : null;
  const brand = (brandedFamily && familyBrand) || publisherBrand;
  const publisherLogo = publisherOverride?.logo || publisherOverride?.logoVariant ? publisherBrand.logo : null;
  return {
    mark: modelLogo ? name : publisherLogo ? provider : brandedFamily ?? history?.mark ?? provider,
    sourceOnly: Boolean(!modelLogo && !publisherLogo && history?.sourceOnly),
    logo: modelLogo ?? publisherLogo ?? history?.logo ?? brand.logo,
    color: publisherOverride?.color ?? history?.color ?? brand.color,
    colorSource: history?.color ? "provider" as const : brand.colorSource,
    colorProvider: publisherOverride ? provider : brandedFamily ?? (history?.color ? history.mark : provider),
  };
}
