import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MODEL_CATEGORIES, RECORD_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { LEADERBOARD_PRESETS } from "../src/shared/catalog/leaderboard-presets";
import { benchmarksForModel, relatedEndpointModelRecords, usageStatisticsForModel } from "../src/shared/catalog/model-benchmark-library";
import { catalogSearchIndex, filterCatalog, searchCatalog, type CatalogFilters } from "../src/shared/catalog/model-library-filter";
import { ModelLibraryDetails } from "../src/app/builder/_catalog/model-library-details";
import type { CatalogEditGuard } from "../src/app/builder/_catalog/catalog-edit-guard";

const language = MODEL_CATEGORIES.find(c => c.id === "language")!;
const scope: CatalogFilters = { category: "language", membership: "all", modelScope: "all", browseMode: "category",
  publisher: "", dateKind: "all", sourceScope: "measured", view: "objects" };
const weekly = LEADERBOARD_PRESETS.find(p => p.id === "openrouter-weekly")!.dataset;

test("weekly platform volumes remain searchable and readable without qualifying four usage-only models as evaluated", () => {
  const rows = [["DeepSeek:DeepSeek V4.1 Flash", 13.5], ["Tencent:Hy4 flash *", 26.6],
    ["MiniMax:MiniMax M3.1 Flash", 4.76], ["NVIDIA:Nemotron 3 Ultra (free)", 4.33]] as const;
  const cards = rows.map(([id]) => language.models.find(m => m.id === id)!);
  const corpus = [{ ...language, models: cards }];
  assert.deepEqual(filterCatalog(corpus, scope), []);
  const indexed = catalogSearchIndex(corpus, {}, {});
  assert.deepEqual(searchCatalog(corpus, "all", indexed, ["openrouter", "用量"])[0].models, cards);
  for (const [i, card] of cards.entries()) {
    assert.deepEqual(benchmarksForModel(card), []);
    const usage = usageStatisticsForModel(card);
    assert.deepEqual(usage, [{ title: weekly.title, metrics: weekly.metric + "：" + rows[i][1], source: weekly.source, sourceUrl: weekly.sourceUrl }]);
    const reject = () => { throw Error("reading a source cannot choose or edit"); };
    const html = renderToStaticMarkup(<ModelLibraryDetails card={{ model: card, category: "language", categoryLabel: "语言模型" }}
      guard={{ leave: reject, confirmation: null } as unknown as CatalogEditGuard} settings={{ colors: {}, descriptions: {}, error: "" }}
      variantId="" removed={false} onVariant={reject} onEdit={reject} onBack={reject} onSelect={null} />);
    assert.match(html, /评测记录 · 0/); assert.match(html, /使用统计（非评测成绩） · 1/);
    assert.ok(html.includes(usage[0].metrics) && html.includes(weekly.source) && html.includes(weekly.sourceUrl));
    assert.deepEqual(usageStatisticsForModel({ ...card, id: "custom:independent" }), []);
  }
});

test("measured siblings, true throughput and cost, and the endpoint's separate model references are conserved", () => {
  const opus = language.models.find(m => m.id === "Anthropic:Claude Opus 5.5")!;
  assert.equal(benchmarksForModel(opus).length, 0);
  assert.equal(usageStatisticsForModel(opus)[0].metrics, weekly.metric + "：6.55");
  assert.ok(opus.family?.variants.some(card => benchmarksForModel(card).length));
  assert.deepEqual(filterCatalog([{ ...language, models: [opus] }], scope)[0].models, [opus]);
  const speedSource = LEADERBOARD_PRESETS.find(p => p.id === "api-throughput")!.dataset;
  const beam = language.models.find(m => m.name === "Beam 1.0" && m.provider === "Reflection")!;
  const speed = benchmarksForModel(beam).find(r => r.title === speedSource.title)!;
  assert.ok(speed.metrics.includes("383.4") && speed.metrics.includes("USD") && speed.metrics.includes("0.28"));
  const kimi = language.models.find(m => m.id === "Kimi:Kimi K3.1 Pro")!;
  assert.ok(benchmarksForModel(kimi).length && usageStatisticsForModel(kimi).length);
  const endpoint = RECORD_CATEGORIES.find(c => c.id === "openrouter")!.models.find(m => m.id === "openrouter:anthropic/claude-opus-5.5")!;
  assert.deepEqual(relatedEndpointModelRecords(endpoint), usageStatisticsForModel(opus));
  assert.deepEqual(usageStatisticsForModel(endpoint), []);
});
