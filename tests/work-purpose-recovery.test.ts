import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { stagePurpose } from "../src/app/builder/_catalog/purpose-intent";
import { forgetPurpose, persistPurpose, readPurposes, restorePurpose, verifyPurpose } from "../src/app/builder/_catalog/purpose-recovery";
import { descriptionHash, readDescriptions, stageDescription } from "../src/app/builder/_catalog/description-recovery";

const card = 'custom:["North","Twin"]';
const peer = 'custom:["South","Twin"]';
const source = { library: "isolated-a", cardId: card, original: "old", baseVersion: 2 };
function temporary(t: TestContext) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const rows = new Map<string, string>();
  const storage = {
    get length() { return rows.size; },
    key: (index: number) => [...rows.keys()][index] ?? null,
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => { rows.set(key, value); },
    removeItem: (key: string) => { rows.delete(key); },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, "localStorage", saved);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  return { storage, rows };
}

test("cold purpose: recover only the submitted scalar, not the other card or summary", async t => {
  const { rows } = temporary(t);
  const hash = await descriptionHash(card), twin = await descriptionHash(peer);
  const description = stageDescription(source.library, hash, 2, "summary", "different");
  const intent = stagePurpose(source, "first");
  const file = persistPurpose(hash, intent).file!;
  assert.ok(file.raw && !/Twin|North|description|summary|custom:/.test(file.raw));
  assert.equal(rows.size, 2);
  assert.equal(readPurposes("other", hash).files.length, 0);
  assert.equal(readPurposes(source.library, twin).files.length, 0);
  const cold = readPurposes(source.library, hash).files[0];
  assert.throws(() => restorePurpose(cold, "other", hash, card));
  assert.throws(() => restorePurpose(cold, source.library, twin, peer));
  const resumed = restorePurpose(cold, source.library, hash, card);
  assert.equal(stagePurpose(source, "first", resumed).operation.operationId, intent.operation.operationId);
  assert.equal(persistPurpose(hash, resumed, cold).file, cold);
  forgetPurpose(cold);
  assert.equal(readDescriptions(source.library, hash).files[0].raw, description.raw);
  assert.equal(rows.size, 1);
});

test("cold purpose: last explicit change retains first receipt even when reverting or clearing", async t => {
  const { rows } = temporary(t);
  const hash = await descriptionHash(card);
  const first = stagePurpose(source, "first");
  let file = persistPurpose(hash, first).file!;
  for (const target of ["second", "old", null, "null"]) {
    const prior = restorePurpose(file, source.library, hash, card);
    const next = stagePurpose(source, target, prior);
    const old = file;
    file = persistPurpose(hash, next, old).file!;
    assert.equal(rows.size, 1);
    assert.throws(() => forgetPurpose(old));
    const stored = readPurposes(source.library, hash).files[0];
    assert.equal(stored.entry.original, "old");
    assert.equal(stored.entry.target, target);
    assert.equal(stored.entry.attempted, "first");
    assert.equal(stored.entry.operation.previous?.operationId, first.operation.operationId);
    assert.equal(stored.entry.operation.baseVersion, 2);
    verifyPurpose(stored, hash, next);
  }
});

test("cold purpose: stale tabs, quota, oversize and damage do not clear or blend records", async t => {
  const { rows, storage } = temporary(t);
  const hash = await descriptionHash(card);
  const intent = stagePurpose(source, "first");
  const file = persistPurpose(hash, intent).file!;
  const parallel = persistPurpose(hash, stagePurpose(source, "independent")).file!;
  assert.equal(rows.size, 2);
  storage.setItem = () => { throw new Error("quota"); };
  for (const text of ["next", "a".repeat(4097)]) {
    assert.ok(persistPurpose(hash, stagePurpose(source, text, intent), file).issue);
    verifyPurpose(file, hash, intent);
  }
  rows.set([...rows.keys()][0], "bad");
  assert.throws(() => verifyPurpose(file, hash, intent));
  assert.throws(() => forgetPurpose(file));
  assert.throws(() => persistPurpose(hash, stagePurpose(source, "new", intent), file));
  const result = readPurposes(source.library);
  assert.ok(result.issue);
  assert.deepEqual(result.files.map(item => item.raw), [parallel.raw]);
  assert.equal(rows.size, 2);
});
