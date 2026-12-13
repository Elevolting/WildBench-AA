import { test } from "node:test";
import assert from "node:assert/strict";
import { customModel, parseCustomData, serializeCustomData } from "../src/shared/model-card-records";
import { purposeDraft, stagePurpose } from "../src/app/builder/_catalog/purpose-intent";

const main = customModel({ provider: "杉", name: "山", details: { purpose: "A", description: "摘要不变" } });
const peer = customModel({ provider: "竹", name: "山", details: { purpose: "对照" } });
const source = { library: "isolated-A", baseVersion: 2, cardId: main.id, original: "A" };
const state = { models: [peer, main], colors: {}, descriptions: {} };

test("purpose intent: same target keeps its token; an explicit return to A is not an empty edit", () => {
  const one = stagePurpose(source, "B");
  assert.equal(stagePurpose(source, "B", one), one);
  const back = stagePurpose(source, "A", one);
  assert.notEqual(back.operation.operationId, one.operation.operationId);
  assert.equal(back.operation.baseVersion, 2);
  assert.deepEqual(back.operation.previous, { operationId: one.operation.operationId, baseVersion: 2 });
  assert.deepEqual([back.original, back.attempted, back.target], ["A", "B", "A"]);
  assert.equal(stagePurpose(source, "A", back), back);
  assert.equal(purposeDraft(serializeCustomData(state), back), serializeCustomData(state));
});

test("purpose intent: missing is distinct from the word null, and clearing edits only this card's purpose", () => {
  const empty = stagePurpose(source, null);
  const retry = stagePurpose(source, "null", empty);
  assert.equal(retry.attempted, null);
  assert.equal(retry.target, "null");
  const draft = parseCustomData(purposeDraft(serializeCustomData(state), empty));
  assert.equal(draft.models[0].details?.purpose, "对照");
  assert.equal(draft.models[1].details?.purpose, undefined);
  assert.equal(draft.models[1].details?.description, "摘要不变");
  assert.equal(stagePurpose({ ...source, original: null }, "A").original, null);
});

test("purpose intent: never transfer another library, revision, target card or original value", () => {
  const attempt = stagePurpose(source, "B");
  for (const update of [{ library: "other" }, { baseVersion: 3 }, { cardId: peer.id }, { original: "C" }]) {
    assert.throws(() => stagePurpose({ ...source, ...update }, "A", attempt));
  }
  assert.throws(() => purposeDraft(serializeCustomData({ ...state, models: [peer] }), attempt));
  assert.throws(() => purposeDraft(serializeCustomData({ ...state,
    descriptions: { [main.id]: { useCase: "他端" } } }), attempt));
});
