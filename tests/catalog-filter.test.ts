import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { browseGroups, catalogBlocks, publisherName } from "../src/shared/catalog/catalog-browse-groups";
import { modelIdentityKey } from "../src/app/builder/_catalog/model-card-records";
import { catalogSearchIndex, catalogTerms, createCatalogSearch, filterCatalog, libraryPublisher, searchCatalog } from "../src/shared/catalog/model-library-filter";
import { MODEL_CATEGORIES, RECORD_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { PROVIDER_CATALOG } from "../src/shared/catalog/provider-catalog";
import { UNIVERSITY_CATEGORY, universityByName } from "../src/shared/catalog/university-entries";

const selection = {
  category: "all", view: "objects", membership: "all", modelScope: "vendors",
  browseMode: "category", publisher: "", dateKind: "all", sourceScope: "all",
} as const;

test("card identities are unique within each directory and provider artwork exists under public", () => {
  for (const categories of [MODEL_CATEGORIES, RECORD_CATEGORIES]) {
    const ids = categories.flatMap(category => category.models.map(model => model.id));
    assert.ok(ids.every(Boolean));
    assert.equal(new Set(ids).size, ids.length);
  }
  assert.equal(new Set(PROVIDER_CATALOG.map(provider => provider.name)).size, PROVIDER_CATALOG.length);
  for (const provider of PROVIDER_CATALOG) {
    assert.doesNotMatch(provider.color, /^#(?:000|000000)$/i, provider.name);
    assert.ok(provider.logoFile, provider.name);
    const files = [provider.logoFile, ...(provider.logoVariants?.map(logo => logo.file) ?? [])];
    for (const file of files) assert.ok(statSync(join("public", "img", "builder-providers", file)).isFile(), file);
  }
});

test("catalog lookups keep exact identities across a clear without leaking provider overrides", () => {
  const sections = filterCatalog(MODEL_CATEGORIES, selection);
  const query = catalogTerms("  WB  Publisher   QA  ASTRA ");
  const personal = createCatalogSearch(sections, {}, { OpenAI: { alias: "WB Publisher QA" } });
  const original = personal("all", query);
  assert.ok(original.some(section => section.models.some(model => model.id === "OpenAI:gpt-6.2-astra")));
  assert.equal(personal("all", catalogTerms(" ")), sections);
  assert.deepEqual(personal("all", query), original);
  assert.deepEqual(createCatalogSearch(sections, {}, {})("all", query), []);
});

test("university membership and multiword alias searches preserve the original institution", () => {
  const schools = filterCatalog(MODEL_CATEGORIES, { ...selection, category: UNIVERSITY_CATEGORY, membership: "985" });
  assert.equal(schools.length, 1);
  assert.ok(schools[0].models.every(model => universityByName(model.name)?.memberships.includes("985")));
  const index = catalogSearchIndex(schools, {}, {});
  const matches = searchCatalog(schools, "all", index, ["pku", "北大"]);
  assert.deepEqual(matches.flatMap(section => section.models.map(model => model.name)), ["北京大学"]);
  assert.equal(searchCatalog(schools, "all", null, []), schools);
});

test("a variant description is searchable on its family and expires with its override", () => {
  const sections = filterCatalog(MODEL_CATEGORIES, { ...selection, category: "language" });
  const family = sections[0].models.find(model => model.family?.variants.length);
  const variant = family?.family?.variants[0];
  assert.ok(variant);
  const terms = ["review-keyword-041"];
  const index = catalogSearchIndex(sections, { [variant.id]: { summary: terms[0] } }, {});
  const matches = searchCatalog(sections, "all", index, terms);
  assert.deepEqual(matches.flatMap(section => section.models), [family]);
  assert.equal(searchCatalog(sections, "all", catalogSearchIndex(sections, {}, {}), terms).length, 0);
});

test("first-party results stay unique across publisher and date groups", () => {
  const filtered = filterCatalog(MODEL_CATEGORIES, { ...selection, sourceScope: "first-party" });
  const sections = searchCatalog(filtered, "first-party", null, []);
  const identities = sections.flatMap(section => section.models.map(modelIdentityKey));
  assert.ok(identities.length > 0);
  assert.equal(new Set(identities).size, identities.length);
  for (const mode of ["publisher", "date"] as const) {
    const grouped = browseGroups(sections, mode, "all");
    const actual = grouped.flatMap(group => group.groups.flatMap(sub => sub.items.map(item => modelIdentityKey(item.model))));
    assert.deepEqual(actual.sort(), [...identities].sort());
  }
});

test("icon-library aliases find university and provider cards until the alias is removed", () => {
  const sections = filterCatalog(MODEL_CATEGORIES, selection);
  const providers = {
    南京信息工程大学: { alias: "WB Campus 74" },
    OpenAI: { alias: "WB Publisher QA" },
  };
  const index = catalogSearchIndex(sections, {}, providers);
  const schools = searchCatalog(sections, "all", index, ["campus", "74"]);
  assert.deepEqual(schools.flatMap(section => section.models.map(model => model.name)), ["南京信息工程大学"]);
  const models = searchCatalog(sections, "all", index, ["publisher", "qa", "astra"]);
  assert.ok(models.some(section => section.models.some(model => model.id === "OpenAI:gpt-6.2-astra")));
  const cleared = catalogSearchIndex(sections, {}, {});
  assert.deepEqual(searchCatalog(sections, "all", cleared, ["wb", "campus", "74"]), []);
});

test("publisher navigation includes every type from the publisher without matching incidental mentions", () => {
  const all = { ...selection, modelScope: "all", browseMode: "publisher" } as const;
  const sections = filterCatalog(MODEL_CATEGORIES, { ...all, publisher: libraryPublisher("OpenAI") });
  assert.ok(sections.some(section => section.id === "agent"));
  assert.ok(sections.some(section => section.id === "coding-plans"));
  assert.ok(sections.every(section => section.models.every(model => publisherName(model) === "OpenAI")));
  const searchable = filterCatalog(MODEL_CATEGORIES, all);
  const mentions = searchCatalog(searchable, "all", catalogSearchIndex(searchable, {}, {}), ["openai"]);
  const unrelated = mentions.flatMap(section => section.models.filter(model => publisherName(model) !== "OpenAI"));
  assert.ok(unrelated.some(model => model.name === "gemma-3n-E4B-it"));
  assert.ok(unrelated.some(model => model.name === "Laguna s 2.1"));
  assert.equal(libraryPublisher("SpaceXAI"), "xAI");
  assert.deepEqual(filterCatalog(MODEL_CATEGORIES, { ...all, publisher: libraryPublisher("Nano Banana") }), []);
});

test("catalog windows keep the source order and never repeat a heading across a split", () => {
  for (const mode of ["publisher", "date", "category"] as const) {
    for (const { groups } of browseGroups(MODEL_CATEGORIES, mode, "all")) {
      const blocks = catalogBlocks(groups);
      assert.ok(blocks.every(block => {
        const count = block.reduce((total, group) => total + group.items.length, 0);
        return count > 0 && count <= 24;
      }));
      const segments = blocks.flat();
      assert.deepEqual(segments.flatMap(part => part.items), groups.flatMap(part => part.items));
      assert.deepEqual(segments.filter(group => group.label).map(group => [group.label, group.items[0]]),
        groups.filter(group => group.label).map(group => [group.label, group.items[0]]));
    }
  }
});
