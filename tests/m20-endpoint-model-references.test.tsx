import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MODEL_CATEGORIES, RECORD_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { isFirstParty, filterCatalog, type CatalogFilters } from "../src/shared/catalog/model-library-filter";
import { benchmarksForModel, relatedEndpointModelRecords } from "../src/shared/catalog/model-benchmark-library";
import { ModelBenchmarkPanel } from "../src/app/builder/model-benchmark-panel";
import { ModelLibraryDetails } from "../src/app/builder/_catalog/model-library-details";
import type { CatalogEditGuard } from "../src/app/builder/_catalog/catalog-edit-guard";

const directory = RECORD_CATEGORIES.find(c => c.id === "openrouter")!;
const endpoint = (id: string) => directory.models.find(c => c.id === "openrouter:" + id)!;
const scope: CatalogFilters = { category: "openrouter", membership: "all", modelScope: "all", browseMode: "category",
  publisher: "", dateKind: "all", sourceScope: "measured", view: "evaluations" };

test("routing directory cards retain public model references, not endpoint-bound measurements or official model status", () => {
  const traffic = endpoint("anthropic/claude-opus-5.5"), codex = endpoint("openai/gpt-5.2-codex");
  const refs = relatedEndpointModelRecords(codex);
  assert.deepEqual(refs.map(r => r.title.match(/Multilingual|Bash Only/)?.[0]), ["Multilingual", "Bash Only"]);
  assert.match(refs[0].metrics, /66\.3%/); assert.match(refs[1].metrics, /72\.8%/);
  assert.match(relatedEndpointModelRecords(traffic)[0].metrics, /6\.55/);
  for (const e of [codex, traffic, endpoint("moonshotai/kimi-k3.1-pro:batch")]) {
    assert.deepEqual(benchmarksForModel(e), []); assert.equal(isFirstParty(e), false);
  }
  assert.deepEqual(relatedEndpointModelRecords({ id: "openrouter:synthetic-alias" }), []);
  assert.deepEqual(relatedEndpointModelRecords({ id: "custom:synthetic" }), []);
  assert.deepEqual(filterCatalog([directory], scope), []);
  assert.deepEqual(filterCatalog([directory], { ...scope, sourceScope: "first-party" }), []);

  const object = MODEL_CATEGORIES.find(c => c.id === "coding-model")!.models.find(m => m.id === "OpenAI:GPT 5.2 Codex")!;
  assert.ok(benchmarksForModel(object).some(r => r.title.includes("Multilingual")));
  const reject = () => { throw Error("displaying references must not write or choose a member"); };
  const html = renderToStaticMarkup(<ModelLibraryDetails card={{ model: object, category: "coding-model", categoryLabel: "编程模型" }}
    guard={{ leave: reject, confirmation: null } as unknown as CatalogEditGuard} settings={{ colors: {}, descriptions: {}, error: "" }}
    removed={false} variantId="" onVariant={reject} onEdit={reject} onBack={reject} onSelect={null} />);
  assert.match(html, /API 端点/); assert.match(html, /相关公开模型参考（非本端点实测） · 2/);
  assert.match(html, /studio-model-benchmarks/);
  const list = renderToStaticMarkup(<ModelBenchmarkPanel records={refs} scope="related" />);
  assert.match(list, /非本端点实测/); assert.match(list, /66\.3%/); assert.match(list, /Bash Only/);
  assert.doesNotMatch(list, /id="studio-model-benchmark/);
  assert.match(renderToStaticMarkup(<ModelBenchmarkPanel records={[]} scope="endpoint" />), /端点实测 · 0/);
});
