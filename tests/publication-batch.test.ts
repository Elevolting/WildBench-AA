import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { PublicationRecord } from "../src/shared/matrix-publication-snapshot";
import type { WorkSummary } from "../src/shared/work-library";
import { enqueuePublication, exportPublicationBatch, runPublicationBatch, type BatchJob } from "../src/shared/publication-batch";
import { publicationArchive } from "../src/shared/publication-archive";

const library = "private-library";
const work = (id: string): WorkSummary =>
  ({ title: "同名", id, version: 18, kind: "matrix", updatedAt: "", count: 5, trashed: false, lastOpened: null });
const record = (id: string): PublicationRecord => ({
  library, id, version: 17, digest: "a".repeat(64), publishedAt: "",
  snapshot: { schema: 1, kind: "matrix", title: "同名", mode: "raw", completeOnly: false, columns: [], rows: [] },
});
const initial = () => ["private-A", "private-B"].reduce((list, id) =>
  enqueuePublication(list, work(id), record(id), ["bars", "table"]), [] as BatchJob[]);
const png = () => new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...new Uint8Array(32)])], { type: "image/png" });
function unpack(bytes: Uint8Array) {
  let off = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = new Map<string, Uint8Array>();
  while (view.getUint32(off, true) === 0x04034b50) {
    const size = view.getUint32(off + 18, true);
    const length = view.getUint16(off + 26, true);
    const name = new TextDecoder().decode(bytes.slice(off + 30, off + 30 + length));
    assert.ok(!entries.has(name));
    off += 30 + length;
    entries.set(name, bytes.slice(off, off + size));
    off += size;
  }
  assert.equal(view.getUint32(off, true), 0x02014b50);
  return entries;
}

test("two same-name works with identical public bodies stay distinct; partial ZIP and retry keep all earlier images", async () => {
  const queue = initial();
  const calls: number[] = [];
  let rendering = false;
  const options = {
    library, active: () => true,
    read: async (job: BatchJob) => {
      assert.ok(!rendering);
      calls.push(job.ordinal);
      if (job.ordinal === 2 && calls.length === 2) throw new Error("private-machine-path");
      return record(job.work.id);
    },
    render: async () => {
      assert.ok(!rendering);
      rendering = true;
      await Promise.resolve();
      rendering = false;
      return png();
    },
    update: (jobs: BatchJob[]) => { assert.ok(jobs.filter(j => j.status === "running").length <= 1); },
  };
  const partial = await runPublicationBatch(queue, options);
  assert.deepEqual(partial.map(j => j.status), ["success", "failed", "success", "success"]);
  const first = await exportPublicationBatch(partial);
  const entries = unpack(first.bytes);
  assert.equal(entries.size, 5);
  assert.doesNotMatch(new TextDecoder().decode(first.bytes), /private-|同名/);
  const manifest = JSON.parse(new TextDecoder().decode(entries.get("manifest.json")!));
  assert.deepEqual(manifest.jobs.map((j: {sourceSlot: number}) => j.sourceSlot), [1, 1, 2, 2]);
  assert.equal(manifest.jobs[1].file, null);
  const success = await runPublicationBatch(partial, options);
  assert.deepEqual(calls, [1, 2, 3, 4, 2]);
  assert.deepEqual(success.map(j => j.attempts), [1, 2, 1, 1]);
  const second = await exportPublicationBatch(success);
  assert.notEqual(second.name, first.name);
  const files = unpack(second.bytes);
  assert.equal(files.size, 6);
  for (const j of success) {
    const { file, sha256 } = j.result!;
    assert.equal(sha256, createHash("sha256").update(files.get(file)!).digest("hex"));
    if (j.ordinal !== 2) {
      assert.equal(j.result, partial[j.ordinal - 1].result);
      assert.deepEqual(entries.get(file), files.get(file));
    }
  }
});

test("cancellation discards a late PNG without starting a subsequent job", async () => {
  let live = true;
  const calls: number[] = [];
  const jobs = await runPublicationBatch(initial(), {
    library, active: () => live, update: () => {},
    read: async job => { calls.push(job.ordinal); return record(job.work.id); },
    render: async () => { if (calls.length === 2) live = false; return png(); },
  });
  assert.deepEqual(calls, [1, 2]);
  assert.deepEqual(jobs.map(j => j.status), ["success", "cancelled", "cancelled", "cancelled"]);
  assert.equal(unpack((await exportPublicationBatch(jobs)).bytes).size, 3);
});

test("wrong work, version, digest and library never render; unsafe or repeated entries fail closed", async () => {
  const changes = [{ id: "private-B" }, { version: 18 }, { digest: "0".repeat(64) }, { library: "peer" }];
  let renders = 0;
  const jobs = await runPublicationBatch(initial(), {
    library, active: () => true, update: () => {},
    read: async job => ({ ...record(job.work.id), ...changes[job.ordinal - 1] }),
    render: async () => { renders++; return png(); },
  });
  assert.equal(renders, 0);
  assert.ok(jobs.every(j => j.status === "failed"));
  assert.throws(() => enqueuePublication(jobs, work("private-A"), record("private-A"), ["table"]));
  assert.throws(() => publicationArchive([["../secret", ""]], 5000));
  assert.throws(() => publicationArchive([["A.png", ""], ["a.png", ""]], 5000));
  assert.throws(() => publicationArchive([["a.png", ""]], 30));
});
