import { z } from "zod";
import { MODEL_CATEGORIES, RECORD_CATEGORIES } from "../../shared/catalog/model-preset-catalog";
import { catalogTerms, createCatalogSearch, recordSectionIds } from "../../shared/catalog/model-library-filter";
import { combinationObservationsForCard, fixedCombinationObservation } from "../../shared/catalog/public-combination-observations";
import { benchmarksForModel } from "../../shared/catalog/model-benchmark-library";
import { libraryId } from "./access";
import { fail } from "./diagnostics";
import { page, searchTerm, slice } from "./protocol";

const sections = [...MODEL_CATEGORIES, ...RECORD_CATEGORIES];
const search = createCatalogSearch(sections, {}, {});
const catalogId = z.string().min(1).max(320).regex(/^[^\p{Cc}]+$/u);
export const catalogQuery = z.strictObject({
  library: libraryId, ...page, q: searchTerm.optional(),
  section: z.enum(["models", "evaluations", "combinations"]).optional(), cardId: catalogId.optional(),
});
export const sourceQuery = z.strictObject({ library: libraryId, ...page, cardId: catalogId, category: searchTerm.optional() });

export function catalog(args: z.infer<typeof catalogQuery>) {
  const matches = search("all", catalogTerms(args.q ?? "")).filter(c => !args.section || (args.section === "combinations"
    ? c.id === "public-combination" : recordSectionIds.has(c.id) === (args.section === "evaluations")));
  const cards = matches.flatMap(({ id, models }) => {
    const visible = args.cardId ? models.flatMap(m => [m, ...m.family?.variants ?? []]).filter(m => m.id === args.cardId) : models;
    return visible.map(model => ({ category: id, model }));
  });
  const selected = slice(cards, args);
  return { scope: "builtin", ...selected, items: selected.items.map(({ category, model }) => ({
    category, cardId: model.id, name: model.name, provider: model.provider,
    version: model.details?.version, date: model.timelineDate, sourceUrl: model.details?.sourceUrl,
    variants: model.family?.variants.map(v => ({ cardId: v.id, name: v.name })), observation: fixedCombinationObservation(model.id),
  })) };
}

export function sources(args: z.infer<typeof sourceQuery>) {
  const matches = sections.filter(s => !args.category || s.id === args.category)
    .flatMap(section => section.models.flatMap(m => [m, ...m.family?.variants ?? []])).filter(m => m.id === args.cardId);
  if (matches.length > 1) fail("AMBIGUOUS_CARD", "多个分类使用这个 ID，请同时指定 category。");
  const [model] = matches;
  if (!model) fail("NO_CARD", "请先搜索内置目录，选择准确的卡片 ID。");
  const details = model.details;
  return { scope: "builtin", cardId: model.id, name: model.name, provider: model.provider, source: details?.sourceUrl,
    facts: details?.facts, references: details?.relatedSources,
    combinations: combinationObservationsForCard(model).map(c => ({ cardId: c.id, name: c.name, checked: c.checked })),
    ...slice(benchmarksForModel(model), args) };
}
