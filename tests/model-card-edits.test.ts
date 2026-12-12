import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeCardDescription, mergeCardDetails, mergeCardField } from "../src/app/builder/_catalog/model-card-edits";
import { parseCustomData, serializeCustomData } from "../src/app/builder/_catalog/model-card-records";
import { StorageRevisionConflict } from "../src/app/builder/storage-revision";

test("custom card text and color changes preserve concurrent fields, including explicit clears", () => {
  const original = { summary: "summary", useCase: "ranking" };
  assert.deepEqual(mergeCardDescription(original, { ...original, summary: "" }, { ...original, useCase: "charts" }),
    { summary: "", useCase: "charts" });
  assert.equal(mergeCardField("颜色", "#113355", "#113355", "#AABBCC"), "#AABBCC");
  assert.equal(mergeCardField("颜色", "#113355", "#AABBCC", "#AABBCC"), "#AABBCC");
  assert.throws(() => mergeCardField("颜色", "#113355", undefined, "#AABBCC"), StorageRevisionConflict);
  assert.throws(() => mergeCardDescription(original, null, { ...original, summary: "new" }), StorageRevisionConflict);
});

test("old cards survive normalization and changing a URL never transfers its original source category", () => {
  const raw = JSON.stringify([{ name: "Model x", provider: "Example", details: {
    purpose: "ranking", sourceUrl: "https://example.com/", sourceKind: "first-party",
  } }]);
  const cards = parseCustomData(raw);
  const [item] = cards.models;
  const base = item.details;
  const saved = { ...base, version: "1.1" };
  const edited = mergeCardDetails(base, { ...base, purpose: "charts" }, saved);
  assert.equal(edited.sourceKind, "first-party");
  assert.equal(edited.version, "1.1");
  const relinked = mergeCardDetails(base, { ...base, sourceUrl: "https://example.org/" }, saved);
  assert.equal(relinked.sourceKind, undefined);
  const encoded = serializeCustomData({ ...cards, models: [{ ...item, details: edited }] });
  assert.deepEqual(Object.keys(JSON.parse(encoded)), ["models", "colors", "descriptions"]);
  assert.deepEqual(parseCustomData(encoded).models[0].details, edited);
  assert.throws(() => mergeCardDetails(base, { ...base, purpose: "charts" }, { ...base, purpose: "other" }),
    StorageRevisionConflict);
});
