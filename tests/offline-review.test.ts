import { test } from "node:test";
import assert from "node:assert/strict";
import { readOfflineReview } from "../src/shared/offline-review";

const max = { id: "review-A", rowId: "east-max", text: "最高档：0 有效\n请复核 <原值> & 权重" };
const low = { id: "review-B", rowId: "east-low", text: "不要将缺测改为零。" };
const sample = { schema: "wildbench-review-v1", snapshotSha256: "b".repeat(64), version: 17, annotations: [max, low] };

test("offline review: preserve literal text, independent stable IDs and immutable inputs", () => {
  const file = readOfflineReview(sample);
  assert.deepEqual(file, sample);
  file.annotations.reverse();
  file.annotations[0].text = "改后";
  assert.equal(sample.annotations[0].rowId, "east-max");
  assert.equal(low.text, "不要将缺测改为零。");
  assert.deepEqual(readOfflineReview({ ...sample, annotations: [low] }).annotations, [low]);
  const second = { ...low, id: "review-C" };
  assert.deepEqual(readOfflineReview({ ...sample, annotations: [low, second] }).annotations, [low, second]);
});
test("offline review: reject unknown keys, invalid digest, missing row ID, duplicated or empty annotations", () => {
  for (const value of [null, [], { ...sample, library: "other" }, { ...sample, version: 17.5 },
    { ...sample, schema: "alien" }, { ...sample, snapshotSha256: "b".repeat(63) },
    { ...sample, annotations: [max, { ...low, id: max.id }] }, { ...sample, annotations: [] },
    { ...sample, annotations: [{ ...max, privateAsset: "marker" }] },
    { ...sample, annotations: [{ ...max, rowId: "" }] }, { ...sample, annotations: [{ ...max, text: "\n" }] }]) {
    assert.throws(() => readOfflineReview(value));
  }
});
test("offline review: refuse suspected private paths, credentials and invalid control characters without echo", () => {
  for (const text of ["/workspace/MARK", "C:\\Users\\MARK", "分享：／ｈｏｍｅ／MARK", "token=MARK", "file:///MARK",
    "MARK" + String.fromCharCode(0), "192.168.1.8 MARK"]) {
    assert.throws(() => readOfflineReview({ ...sample, annotations: [{ ...max, text }] }), (error: Error) =>
      error.message.includes("疑似") && !error.message.includes("MARK"));
  }
});
test("offline review: enforce note count, per-note limit and UTF-8 document ceiling", () => {
  const notes = (n: number, size: number) => Array.from({ length: n }, (_, i) => ({ ...max, id: "review-" + i, text: "字".repeat(size) }));
  assert.equal(readOfflineReview({ ...sample, annotations: notes(500, 1) }).annotations.length, 500);
  assert.throws(() => readOfflineReview({ ...sample, annotations: notes(501, 1) }), /500/);
  assert.throws(() => readOfflineReview({ ...sample, annotations: notes(1, 2001) }), /2000/);
  assert.throws(() => readOfflineReview({ ...sample, annotations: notes(100, 2000) }), /512/);
});
