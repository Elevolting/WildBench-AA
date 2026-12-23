import { findCatalogProvider } from "../provider-catalog";
import { RECORD_CATEGORIES } from "../model-preset-catalog";
import { browseDate, publisherName, type BrowseMode, type DateKind } from "../catalog-browse-groups";
import type { ModelCategory } from "../catalog-entities";
import { catalogDisplayName, catalogPublisherLabel } from "../catalog-display-name";
import type { CustomProviderEntry } from "../custom-logos";
import { modelDescription, modelIdentityKey, type ModelDescriptionOverride, type ModelDescriptionOverrides } from "./model-card-records";
import { benchmarksForModel } from "../model-benchmark-library";
import type { ModelPreset } from "../model-preset-entries";
import { isCompanyPostTraining, isVendorModel, type PublisherScope } from "../model-publisher-scope";
import { UNIVERSITY_CATEGORY, universityMatchesMembership, type UniversityFilter } from "../university-entries";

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
  return model.details?.sourceKind === "first-party" && Boolean(model.details.sourceUrl);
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

export function catalogSearchIndex(
  sections: readonly ModelCategory[],
  descriptions: ModelDescriptionOverrides,
  providers: Readonly<Record<string, Pick<CustomProviderEntry, "alias">>>,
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
      model.timelineDate?.value, model.keywords, model.note, model.details?.version,
      model.details?.facts?.map(fact => fact.value).join(" "),
      ...members.flatMap(item => {
        const { summary, useCase } = modelDescription(item, descriptionOverrideFor(descriptions, item.id));
        return [summary, useCase];
      }),
      ...(model.references?.endpoints?.map(item => item.details?.version) ?? []),
      ...(model.references?.releases?.map(item => item.name) ?? []),
      model.references?.historical?.keywords, model.references?.omniDoc?.name,
      ...(section.id === UNIVERSITY_CATEGORY ? [] : members.flatMap(item => benchmarksForModel(item).map(record => record.title))),
    ].join(" ").toLowerCase();
    index.set(model, text);
  }
  return index;
}

export function searchCatalog(sections: readonly ModelCategory[], sourceScope: SourceScope,
  index: ReadonlyMap<ModelPreset, string> | null, terms: readonly string[]): readonly ModelCategory[] {
  if (!terms.length && sourceScope !== "first-party") return sections;
  const visibleDocumented = new Set<string>();
  return sections.map(section => ({
    ...section,
    models: section.models.filter(model => {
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
  })).filter(({ models }) => models.length > 0);
}
