import { useMemo } from "react";
import { modelIdentityKey, type ModelDescriptionOverrides } from "../../../shared/model-card-records";
import { browseGroups, catalogBlocks, catalogPublishers } from "../../../shared/catalog/catalog-browse-groups";
import type { ModelCategory } from "../../../shared/catalog/catalog-entities";
import {
  archivedFallbackQueryNotice, catalogIdentityNotice, catalogTerms, createCatalogSearch, filterCatalog, isFirstParty,
} from "../../../shared/catalog/model-library-filter";
import { UNIVERSITY_CATEGORY } from "../../../shared/catalog/university-entries";
import type { CatalogSearch } from "./use-catalog-history";

function resultPages(sections: readonly ModelCategory[], mode: CatalogSearch["browseMode"], date: CatalogSearch["dateKind"]) {
  const groups = browseGroups(sections, mode, date);
  const blocks = groups.map(({ id, label, groups }) => ({ id, label, pages: catalogBlocks(groups) }));
  return { sections, groups, blocks, resultCount: sections.reduce((count, section) => count + section.models.length, 0) };
}

export function useCatalogResults(search: CatalogSearch, categories: readonly ModelCategory[],
  descriptions: ModelDescriptionOverrides, providers: Readonly<Record<string, { alias?: string }>>) {
  const { query, category, membership, modelScope, sourceScope, view, browseMode } = search;
  const publisher = browseMode === "publisher" ? search.publisher : "";
  const dateKind = browseMode === "date" ? search.dateKind : "all";
  const firstParty = useMemo(() => new Set(categories.flatMap(section =>
    section.models.filter(isFirstParty).map(modelIdentityKey))).size, [categories]);
  const publishers = useMemo(() => browseMode === "publisher" ? catalogPublishers(categories) : [], [browseMode, categories]);
  const filters = useMemo(() => catalogTerms(query), [query]);

  // Changing how the same rows are grouped must not invalidate their search index.
  const filtered = useMemo(() => filterCatalog(categories, {
    category, membership, sourceScope, view, modelScope, publisher, dateKind,
    browseMode: publisher ? "publisher" : dateKind !== "all" ? "date" : "category",
  }), [categories, category, membership, sourceScope, publisher, dateKind, view, modelScope]);
  const lookup = useMemo(() => createCatalogSearch(filtered, descriptions, providers), [filtered, descriptions, providers]);
  const all = useMemo(() => resultPages(lookup(sourceScope, []), browseMode, dateKind), [lookup, sourceScope, browseMode, dateKind]);
  const result = useMemo(() => filters.length ? resultPages(lookup(sourceScope, filters), browseMode, dateKind) : all,
    [filters, lookup, sourceScope, all, browseMode, dateKind]);
  const identityNotice = view === "providers" ? "" : archivedFallbackQueryNotice(filters)
    || (view === "objects" ? catalogIdentityNotice(filters, result.sections) : "");
  const filterKey = JSON.stringify([view, category, category === UNIVERSITY_CATEGORY ? membership : "all", modelScope,
    browseMode, publisher, dateKind, sourceScope]);
  return { ...result, identityNotice, publishers, firstParty, filterKey, filters, searching: filters.length > 0 };
}
