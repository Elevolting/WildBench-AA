import { standardAstraAliases, standardAstraGeneration } from "./model-label";
import { findCatalogProvider } from "./provider-catalog";
import { RECORD_CATEGORIES } from "./model-preset-catalog";
import { browseDate, publisherName, type BrowseMode, type DateKind } from "./catalog-browse-groups";
import type { ModelCategory } from "./catalog-entities";
import { catalogDisplayName, catalogPublisherLabel } from "./catalog-display-name";
import { modelDescription, modelIdentityKey, type ModelDescriptionOverride, type ModelDescriptionOverrides } from "../model-card-records";
import { benchmarksForModel, usageStatisticsForModel } from "./model-benchmark-library";
import type { ModelPreset } from "./model-preset-entries";
import { isCompanyPostTraining, isVendorModel, type PublisherScope } from "./model-publisher-scope";
import { UNIVERSITY_CATEGORY, universityMatchesMembership, type UniversityFilter } from "./university-entries";

export type SourceScope = "all" | "first-party" | "measured" | "openrouter" | "historical" | "omnidoc";

export interface CatalogFilters {
  category: string;
  membership: UniversityFilter;
  modelScope: PublisherScope;
  browseMode: BrowseMode;
  publisher: string;
  dateKind: "all" | DateKind;
  sourceScope: SourceScope;
  view: "objects" | "providers" | "evaluations";
}

export const recordSectionIds = new Set(RECORD_CATEGORIES.map(section => section.id));
export const objectTypes = [
  { id: "models", label: "模型", categories: ["language", "coding-model", "document", "image", "anime", "video", "speech", "embedding", "structured"] },
  { id: "tools", label: "Agent 与软件工具", categories: ["agent", "harness", "agent-sdk", "agent-platform", "document-tools"] },
  { id: "subscriptions", label: "订阅与套餐", categories: ["coding-plans"] },
  { id: "other", label: "娱乐与自建", categories: ["entertainment", "custom"] },
];
const modelTypes = new Set(objectTypes[0].categories);

export function participantCatalogKind(section:string):"model"|"harness"|undefined {
  return section==="harness"?"harness":modelTypes.has(section)?"model":undefined;
}

export function canRank(category: string): boolean {
  return !recordSectionIds.has(category) || category === "agent-config";
}

export function isFirstParty(model: ModelPreset): boolean {
  // A source URL and category on an authored card remain the author's declaration,
  // not this catalog's verified first-party identity.
  return !model.id.startsWith("custom:") && model.details?.sourceKind === "first-party" && Boolean(model.details.sourceUrl);
}

export function descriptionOverrideFor(overrides: ModelDescriptionOverrides, id: string): ModelDescriptionOverride | undefined {
  return Object.hasOwn(overrides, id) ? overrides[id] : undefined;
}

function modelMembers(model: ModelPreset): readonly ModelPreset[] {
  return model.family ? [model, ...model.family.variants] : [model];
}

export function libraryPublisher(name: string): string {
  return findCatalogProvider(name) ? publisherName({ provider: name }) : name;
}

export function filterCatalog(categories: readonly ModelCategory[], selection: CatalogFilters): ModelCategory[] {
  const { category, membership, modelScope, browseMode, publisher, dateKind, sourceScope, view } = selection;
  const broad = objectTypes.find(group => category === "type-" + group.id);
  return categories.filter(({ id }) => category === "all" || id === category || broad?.categories.includes(id)).map(section => ({
    ...section,
    models: section.models.filter(model => {
      const isUniversity = section.id === UNIVERSITY_CATEGORY;
      if (isUniversity && category === UNIVERSITY_CATEGORY && !universityMatchesMembership(model.name, membership)) return false;
      if (view === "objects" && category !== UNIVERSITY_CATEGORY) {
        if (modelScope === "posttrained" && (!modelTypes.has(section.id) || !isCompanyPostTraining(model))) return false;
        if (modelScope === "vendors" && modelTypes.has(section.id) && !isVendorModel(model)) return false;
      }
      if (browseMode === "publisher" && publisher && publisherName(model) !== publisher) {
        // Custom cards display their original spelling even when the built-in publisher has a canonical label.
        if (section.id !== "custom" || libraryPublisher(model.provider) !== publisher) return false;
      }
      if (browseMode === "date" && dateKind !== "all" && !browseDate(model, dateKind)) return false;
      switch (sourceScope) {
        case "first-party": return isFirstParty(model);
        case "openrouter": return Boolean(model.references?.endpoints?.length);
        case "historical": return Boolean(model.references?.historical);
        case "omnidoc": return Boolean(model.references?.omniDoc);
        case "measured": return !isUniversity && modelMembers(model).some(item => benchmarksForModel(item).length);
        case "all": return true;
      }
    }),
  })).filter(({ models }) => models.length > 0);
}

export function catalogTerms(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/** Keep the index for the lifetime of this immutable catalog and its overrides.
 * Empty queries, including clearing the field, do not build or evict it. */
export function createCatalogSearch(
  sections: readonly ModelCategory[],
  descriptions: ModelDescriptionOverrides,
  providers: Readonly<Record<string, { alias?: string }>>,
) {
  let index: ReadonlyMap<ModelPreset, string> | null = null;
  return (scope: SourceScope, terms: readonly string[]) => {
    if (terms.length) index ??= catalogSearchIndex(sections, descriptions, providers);
    return searchCatalog(sections, scope, index, terms);
  };
}

export function catalogSearchIndex(
  sections: readonly ModelCategory[],
  descriptions: ModelDescriptionOverrides,
  providers: Readonly<Record<string, { alias?: string }>>,
): ReadonlyMap<ModelPreset, string> {
  const aliases = new Map<string, string>();
  for (const [name, entry] of Object.entries(providers)) {
    if (entry.alias) aliases.set(name, entry.alias);
  }
  const index = new Map<ModelPreset, string>();
  for (const section of sections) for (const model of section.models) {
    const members = modelMembers(model);
    const names = [catalogDisplayName(model), model.name, catalogPublisherLabel(model), model.provider];
    const customAliases = aliases.size ? new Set(names.map(name => aliases.get(name))) : [];
    const text = [
      ...names, ...customAliases,
      ...(section.id === "language" && model.provider === "OpenAI" && model.family ? standardAstraAliases(model.name) : []),
      model.timelineDate?.value, model.keywords, model.note, model.details?.version,
      model.details?.facts?.map(fact => fact.value).join(" "),
      ...members.flatMap(item => {
        const { summary, useCase } = modelDescription(item, descriptionOverrideFor(descriptions, item.id));
        return [summary, useCase];
      }),
      ...(model.references?.endpoints?.map(item => item.details?.version) ?? []),
      ...(model.references?.releases?.map(item => item.name) ?? []),
      model.references?.historical?.keywords, model.references?.omniDoc?.name,
      ...(section.id === UNIVERSITY_CATEGORY ? [] : members.flatMap(item => [...benchmarksForModel(item), ...usageStatisticsForModel(item)].map(record => record.title))),
    ].join(" ").toLowerCase();
    index.set(model, text);
  }
  return index;
}

// Verified, exact object spellings only. Do not infer a revision from a rolling API alias.
const exactLanguageIds=new Map<string,string>([
  ["gemini 4 hydrogen","Google:gemini-4-hydrogen"],["gemini-4-hydrogen","Google:gemini-4-hydrogen"],
  ["google gemini 4 hydrogen","Google:gemini-4-hydrogen"],["gemini 4 hydrogen xhigh","Google:gemini-4-hydrogen"],
  ["gemini 4 hydrogen (xhigh)","Google:gemini-4-hydrogen"],["gemini-4-hydrogen xhigh","Google:gemini-4-hydrogen"],
  ["gemini helium","Google:Gemini Helium"],["gemini-helium","Google:Gemini Helium"],["google gemini helium","Google:Gemini Helium"],
  ["step 5","StepFun:Step 5"],["step-5","StepFun:Step 5"],
  ["step 5 preview","StepFun:Step 5 Preview"],["step-5-preview","StepFun:Step 5 Preview"],
  ["deepseek v4.1 flash 1017","DeepSeek:DeepSeek V4.1 Flash 1017"],["deepseek-v4.1-flash-1017","DeepSeek:DeepSeek V4.1 Flash 1017"],
  ["deepseek v4.1 flash 1017 (max)","DeepSeek:DeepSeek V4.1 Flash 1017"],
  ["deepseek v4.1 flash 1214","DeepSeek:DeepSeek V4.1 Flash 1214"],["deepseek-v4.1-flash-1214","DeepSeek:DeepSeek V4.1 Flash 1214"],
  ["deepseek v4.1 flash 1214 (max)","DeepSeek:DeepSeek V4.1 Flash 1214"],
]);
function exactLanguageId(terms:readonly string[]):string|undefined { return exactLanguageIds.get(terms.join(" ")); }

export function catalogIdentityNotice(terms:readonly string[],sections:readonly ModelCategory[]):string {
  if(terms.join(" ")==="deepseek-flash")return "deepseek-flash 是可迁移的 API 服务标识，不是某个历史版本的固定选择器。保留相关资料，仍须明确选用实际参评配置。";
  const id=exactLanguageId(terms);
  if(!id)return "";
  const card=sections.find(s=>s.id==="language")?.models.find(m=>m.id===id);
  return card?
    "精确目录入口："+card.provider+" · "+card.name+"。其他匹配保留为独立卡或相关资料；不会自动选用档位或绑定模型。":
    "当前筛选未列出此精确原厂目录卡；保留其他匹配资料，不会自动替换指定模型。";
}

// These three 12/16 archived labels are not established complete run recipes.
// A matching search conveys that limitation; it creates neither an object nor a search alias.
const unresolvedArchivedFallbackBases=["Claude Fable 5.2","Claude Opus 5.5","Claude Sonnet 5.5"] as const;
export function archivedFallbackQueryNotice(terms:readonly string[]):string {
  const query=terms.join(" ").normalize("NFKC").trim().toLowerCase().replace(/\s*,\s*/g,", ");
  if(!unresolvedArchivedFallbackBases.some(name=>query===name.toLowerCase()+" (max, default fallback)"))return "";
  return "此原标签保留在「智能指数精选 · 2026-12-16」。当前目录未核实完整实际回退配置；相关基础模型、普通 max 或同名 Claude Code 运行记录均不是原历史配置的替代，不会自动继承其分数。";
}
export function archivedFallbackRecordNotice(category:string,model:Pick<ModelPreset,"id"|"name"|"provider">):string {
  if(category!=="agent-config"||model.provider!=="Anthropic")return "";
  if(!unresolvedArchivedFallbackBases.some(base=>{
    const name="Claude Code - "+base+" (Max, Default Fallback)";
    return model.id==="Anthropic:"+name&&model.name===name;
  }))return "";
  return "这是独立的 Claude Code 名义评测运行记录，不是「智能指数精选 · 2026-12-16」所保留的同名模型历史行。完整实际回退配置未核实；请分别保留原来源与成绩，不能互作替代。";
}

function prioritizeExactLanguage(section:ModelCategory,id:string|undefined):ModelCategory{
  if(section.id!=="language"||!id)return section;
  const i=section.models.findIndex(m=>m.id===id);
  // Keep every text match (including independent namesakes) and all filter decisions.
  if(i<=0)return section;
  return {...section,models:[section.models[i],...section.models.slice(0,i),...section.models.slice(i+1)]};
}

export function searchCatalog(sections: readonly ModelCategory[], sourceScope: SourceScope,
  index: ReadonlyMap<ModelPreset, string> | null, terms: readonly string[]): readonly ModelCategory[] {
  if (!terms.length && sourceScope !== "first-party") return sections;
  // Full search terms ordinarily match notes and source titles as well as names. An exact
  // standard-family lookup must not turn a sibling's cross-generation citation or Pro prefix into that family.
  const wanted = standardAstraGeneration(terms.join(" "));
  const exact=exactLanguageId(terms);
  const visibleDocumented = new Set<string>();
  return sections.map(section => ({
    ...section,
    models: section.models.filter(model => {
      if (wanted && section.id === "language" && model.provider === "OpenAI" && !model.id.startsWith("custom:")) {
        // Notes on other first-party language cards (e.g. Sol) also cite Astra.
        // A fully spelled standard-family name is an identity lookup, not a notes search.
        if (standardAstraGeneration(model.name) !== wanted) return false;
      }
      if (terms.length) {
        const text = index?.get(model);
        if (text === undefined) throw new Error(`Missing catalog search text for ${model.id}`);
        if (!terms.every(term => text.includes(term))) return false;
      }
      if (sourceScope !== "first-party") return true;
      const identity = modelIdentityKey(model);
      if (visibleDocumented.has(identity)) return false;
      visibleDocumented.add(identity);
      return true;
    }),
  })).filter(({ models }) => models.length > 0).map(section=>prioritizeExactLanguage(section,exact));
}
