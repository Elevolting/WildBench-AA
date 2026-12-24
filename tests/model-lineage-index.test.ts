import assert from "node:assert/strict";
import { test } from "node:test";
import { HISTORICAL_MODEL_CARDS } from "../src/shared/catalog/historical-model-library";
import { visibleBasePublishers } from "../src/app/builder/model-base-publishers";
import { modelLineage } from "../src/app/builder/model-lineage";

function historicalCard(repo: string) {
  const card = HISTORICAL_MODEL_CARDS.find(model => model.id.toLowerCase() === `historical-hf:${repo.toLowerCase()}`);
  assert.ok(card, repo);
  return card;
}

const fusion = historicalCard("agentlans/Llama3.1-SuperDeepFuse");
const qwen = historicalCard("Qwen/Qwen2.5-14B-Instruct");
const hindi = historicalCard("1-800-llms/Qwen-2.5-14B-Hindi-Custom-Instruct");

test("chart marks and full lineage agree on the selected repository, base order and intermediate sources", () => {
  const simple = { name: fusion.name + " (high)", provider: fusion.provider };
  assert.deepEqual(visibleBasePublishers(simple), ["FuseAI", "Meta", "DeepSeek"]);
  const linked = { ...qwen, references: { historical: fusion } };
  assert.deepEqual(visibleBasePublishers(linked), visibleBasePublishers(simple));
  const bases = modelLineage(linked);
  assert.deepEqual(bases, modelLineage(fusion));
  assert.deepEqual(bases.map(base => base.repo), [
    "FuseAI/FuseChat-Llama-3.1-8B-Instruct", "meta-llama/Meta-Llama-3.1-8B-Instruct", "deepseek-ai/DeepSeek-R1-Distill-Llama-8B",
  ]);
  assert.equal(bases[0].sourceUrl, "https://huggingface.co/agentlans/Llama3.1-SuperDeepFuse/blob/4fbcc81c2c9341f72f921bcc6d17523c62e8b099/README.md");
  assert.deepEqual(bases[1].intermediates, [{
    repo: "arcee-ai/Llama-3.1-SuperNova-Lite",
    sourceUrl: "https://huggingface.co/arcee-ai/Llama-3.1-SuperNova-Lite/blob/76246ca4448c1a11787daee0958b60ab27f17774/README.md",
  }]);
  assert.equal(bases[2].intermediates, undefined);
  assert.ok(modelLineage(hindi)[0].sourceUrl.endsWith("/data/train-00000-of-00001.parquet"));
});

test("a pinned revision must match even when an explicit historical ID overrides another repository", () => {
  const source = { name: qwen.name, provider: qwen.provider, details: fusion.details };
  assert.deepEqual(modelLineage(source), modelLineage(fusion));
  const wrong = { ...fusion, details: { sourceUrl: qwen.details?.sourceUrl } };
  for (const model of [wrong, { ...qwen, references: { historical: wrong } }]) {
    assert.deepEqual(visibleBasePublishers(model), []);
    assert.deepEqual(modelLineage(model), []);
  }
  const pinned = { ...source, details: { sourceUrl: modelLineage(fusion)[0].sourceUrl } };
  assert.deepEqual(modelLineage(pinned), modelLineage(fusion));
});

test("a shared name does not merge issuers, and company post-training aliases retain priority", () => {
  const thirdParty = historicalCard("braindao/Qwen2.5-14B-Instruct");
  assert.deepEqual(visibleBasePublishers({ name: qwen.name, provider: qwen.provider }), []);
  assert.deepEqual(visibleBasePublishers({ name: qwen.name, provider: thirdParty.provider }), ["Qwen"]);
  assert.notEqual(modelLineage(thirdParty)[0].sourceUrl, modelLineage(qwen)[0].sourceUrl);
  const company = { name: "SWE-2.1 Ultrafast", provider: "Cognition", references: { historical: fusion } };
  assert.deepEqual(visibleBasePublishers(company), ["Moonshot AI"]);
  assert.equal(modelLineage(company)[0].repo, "moonshotai/Kimi-K3");
  assert.deepEqual(visibleBasePublishers({ provider: "deepseek-ai", name: "DeepSeek-R1-Distill-Llama-8B (max)" }), ["Meta"]);
});
