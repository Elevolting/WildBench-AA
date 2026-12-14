import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { awaiting, prepareBatch, readBatch, submitBatch } from "../src/app/builder/studio/evaluation-batch-client";
import { readEvaluationFile } from "../src/app/builder/studio/evaluation-file";

test("file SHA-256 includes the BOM and original line endings without retaining the file", async () => {
  const content = "\uFEFFmodel,score\r\nA,85\r\n";
  const file = await readEvaluationFile(new File([content], "sample.csv"), () => true);
  assert.equal(file?.fileDigest, createHash("sha256").update(content).digest("hex"));
  assert.deepEqual(file?.headings, ["model", "score"]);
});

test("evaluation undo recovery binds the route, digest and library; lost ACK never retries implicitly", async () => {
  const library = "example";
  const store = new Map<string, string>();
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const fetch = globalThis.fetch;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    get length() { return store.size; },
    key: (n: number) => [...store.keys()][n],
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  } });
  bindLibrary(library);
  try {
    const action = { library, operationId: "restore", baseVersion: 9 };
    const undo = { id: "A", batchId: "original", baseVersion: 9, cells: [], undone: false };
    const pending = await prepareBatch(action, undo);
    assert.notEqual((await prepareBatch(action, { ...undo, id: "B" })).digest, pending.digest);
    let count = 0;
    globalThis.fetch = async (url, options) => {
      count++;
      assert.equal(url, "/api/v1/evaluation-batches/original/undo/A");
      assert.equal(options?.body, JSON.stringify(action));
      throw new Error("lost ACK");
    };
    await assert.rejects(submitBatch(pending), /lost ACK/);
    assert.equal(count, 1);
    assert.deepEqual([...store.values()], [pending.digest]);
    assert.equal(awaiting("other").length, 0);
    const [hint] = awaiting(library);
    const receipt = { batchId: "restore", requestDigest: pending.digest,
      targets: [{ id: "A", baseVersion: 9, acceptedVersion: 10, cells: [] }] };
    globalThis.fetch = async (url, options) => {
      assert.equal(url, "/api/v1/evaluation-batches/restore");
      assert.equal(options?.method, "GET");
      assert.equal(new Headers(options?.headers).get("X-WildBench-Evaluation-Digest"), pending.digest);
      return Response.json({ library, receipt });
    };
    bindLibrary("other");
    await assert.rejects(readBatch(library, hint.batchId, hint.digest), /原工作库/);
    assert.equal(store.size, 1);
    bindLibrary(library);
    assert.deepEqual(await readBatch(library, hint.batchId, hint.digest), receipt);
    assert.equal(store.size, 0);
  } finally {
    bindLibrary();
    globalThis.fetch = fetch;
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
