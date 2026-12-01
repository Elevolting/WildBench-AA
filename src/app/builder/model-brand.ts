import { getCustomProvider } from "./custom-logos";
import type { ModelIdentity } from "./model-preset-entries";
import { providerBrand } from "./model-ranking";

function familyBrandName(name: string, provider: string): string | null {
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
  const family = familyBrandName(name, provider);
  const brand = family ? providerBrand(family) : publisherBrand;
  const publisherLogo = publisherOverride?.logo || publisherOverride?.logoVariant ? publisherBrand.logo : null;
  return {
    mark: modelLogo ? name : publisherLogo ? provider : family ?? provider,
    logo: modelLogo ?? publisherLogo ?? brand.logo,
    color: publisherOverride?.color ?? brand.color,
    colorSource: brand.colorSource,
    colorProvider: publisherOverride ? provider : family ?? provider,
  };
}
