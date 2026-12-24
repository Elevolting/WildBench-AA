import { test, type TestContext } from "node:test";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { WorkStore } from "../src/backend/work-library/store";
import { progress, upload, unpack } from "../src/backend/work-library/staging";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "wa-staging-"));
  const store = new WorkStore(join(root, "sample"));
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
  const value = { source: "合成旧稿", entries: [{ key: "bad", raw: "分块" }] };
  const bytes = Buffer.from(JSON.stringify(value));
  const digest = createHash("sha256").update(bytes).digest("hex");
  const part = { n: 0, size: bytes.length, encoded: bytes.toString("hex") };
  return { store, value, digest, part };
}

test("staging: a damaged part can be repaired conditionally without losing the whole-file check", t => {
  const { store, digest, part, value } = fixture(t);
  const broken = { ...part, encoded: "fa" + part.encoded.slice(2) };
  upload(store, digest, broken);
  const status = progress(store, digest);
  assert.deepEqual(status.parts, [0]);
  const [prior] = status.receipts;
  assert.notEqual(prior.sha256, digest);
  assert.throws(() => unpack(store, { stage: digest }), TypeError);
  assert.throws(() => upload(store, digest, part), TypeError);
  assert.deepEqual(progress(store, digest), status);
  upload(store, digest, { ...part, replaceTag: prior.tag });
  assert.equal(progress(store, digest).receipts[0].sha256, digest);
  assert.deepEqual(unpack(store, { stage: digest }), value);
  assert.deepEqual(store.list(), []);
  assert.deepEqual(store.batches(), []);
});

test("staging: missing ack may replay, stale repair cannot overwrite a newer part", t => {
  const { store, digest, part, value } = fixture(t);
  const wrongLength = { n: 0, size: 1, encoded: "78" };
  upload(store, digest, wrongLength);
  const [old] = progress(store, digest).receipts;
  const fix = { ...part, replaceTag: old.tag };
  const ack = upload(store, digest, fix);
  assert.deepEqual(upload(store, digest, fix), ack);
  assert.throws(() => upload(store, digest, { ...wrongLength, replaceTag: old.tag }), TypeError);
  assert.deepEqual(unpack(store, { stage: digest }), value);
});
