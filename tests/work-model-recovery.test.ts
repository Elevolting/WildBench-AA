import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { descriptionDraft, descriptionHash, forgetDescription, readDescriptions, stageDescription, verifyDescription } from "../src/app/builder/_catalog/description-recovery";
import { parseCustomData, serializeCustomData } from "../src/shared/model-card-records";

function temporary(t: TestContext) {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const data = new Map<string, string>();
  const storage = {
    get length() { return data.size; },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, text: string) => { data.set(key, text); },
    removeItem: (key: string) => { data.delete(key); },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  return data;
}
const models = serializeCustomData(parseCustomData(JSON.stringify({
  models: ["North", "South"].map(provider => ({ name: "Same", provider,
    details: { purpose: "DoNotStore", description: provider === "North" ? "initial" : "OtherDescription" } })),
  descriptions: {}, colors: { '["north","same"]': "#2552F8" },
})));
const [a, b] = parseCustomData(models).models;

test("existing model: default summary only, null roundtrip, scoped library / exact card, no other contents persisted", async t => {
  const db = temporary(t);
  const hash = await descriptionHash(a.id);
  assert.notEqual(hash, await descriptionHash(b.id));
  const first = stageDescription("library-1", hash, 2, "initial", null);
  assert.equal(db.size, 1);
  assert.ok(first.raw && !/DoNotStore|OtherDescription|2552F8|North|South|Same|purpose|models":/.test(first.raw));
  assert.equal(readDescriptions("library-2", hash).files.length, 0);
  assert.equal(readDescriptions("library-1", await descriptionHash(b.id)).files.length, 0);
  const pending = readDescriptions("library-1", hash).files[0];
  assert.equal(pending.entry.target, null);
  const preview = parseCustomData(descriptionDraft(models, a.id, pending.entry.target));
  assert.equal(preview.models[0].details?.description, undefined);
  assert.equal(preview.models[0].details?.purpose, "DoNotStore");
  assert.deepEqual(preview.models[1], b);
  assert.deepEqual(preview.colors, parseCustomData(models).colors);
  assert.throws(() => descriptionDraft(models, "gone", "new"));
  const back = stageDescription("library-1", hash, 2, "initial", "initial", pending);
  assert.equal(back.entry.operation.previous?.operationId, first.entry.operation.operationId);
  assert.equal(back.entry.attempted, null);
  assert.equal(back.entry.original, back.entry.target);
  assert.equal(db.size, 1);
  assert.throws(() => verifyDescription(pending));
  assert.equal(stageDescription("library-1", hash, 2, "initial", "initial", back), back);
  forgetDescription(back);
  assert.equal(db.size, 0);
});

test("model pending metadata: oversize stays in memory, changed or corrupt entries cannot hide or replace valid ones", async t => {
  const db = temporary(t), hash = await descriptionHash(a.id);
  const long = stageDescription("library-1", hash, 2, "initial", "测".repeat(4097));
  assert.equal(db.size, 0);
  assert.match(long.issue!, /4096/);
  const old = stageDescription("library-1", hash, 2, "initial", "edited");
  const k = [...db.keys()][0];
  db.set(k, "damaged");
  const newer = stageDescription("library-1", hash, 2, "initial", "peer");
  const result = readDescriptions("library-1");
  assert.equal(result.files.length, 1);
  assert.equal(result.files[0].raw, newer.raw);
  assert.match(result.issue, /损坏/);
  assert.throws(() => forgetDescription(old));
  assert.equal(db.get(k), "damaged");
});
