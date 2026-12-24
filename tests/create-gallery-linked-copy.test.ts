import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareGalleryLinkedCopy } from "../src/app/builder/chart-library/create-linked-editable-copy";
import { LinkedSaveUnconfirmed, readStudioLinkedItem, prepareStudioLinkedSave }
  from "../src/app/builder/studio/_matrix/studio-linked-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { linkedMatrixWorkMode, projectPublicLinkedMatrixWork, readLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument }
  from "../src/shared/matrix-linked-work";
import { itemsRoute, type Item } from "../src/shared/work-items";

test("linked Gallery action and Studio transport use the real private route once, reconcile double loss only by reads, and preserve edited copies", async t => {
  const folder = mkdtempSync(join(tmpdir(), "m17-linked-action-"));
  const store = new WorkStore(folder);
  const app = createApi({ version: "test", buildId: "m17-linked-action" }, store);
  const library = libraryIdentity(store).id;
  const nativeId = "linked-native-chart";
  const same = { name: "同名档位", provider: "同厂" };
  const raw = "\uFEFF" + JSON.stringify({
    kind: "linked", title: "原作者的连线", description: "原作者的说明", source: "原来源", referenceUrl: "#",
    x: { label: "原时延", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    y: { label: "原得分", unit: "分", format: "number", scale: "linear", better: "higher", reversed: false },
    points: [
      { ...same, series: "甲", x: 8, y: 0, samples: 0, order: 0 },
      { ...same, series: "乙", x: 20, y: 3 },
      { ...same, series: "甲", x: 8, y: 0, order: -2 },
      { ...same, series: "乙", x: 1, y: 0, samples: 0 },
    ],
  }, null, 2) + "\n";
  const native: Item = { id: nativeId, version: 1, body: { id: nativeId, kind: "chart", document: raw } };
  store.save({ id: nativeId, baseVersion: 0, operationId: "seed-linked-native", body: { ...native.body } });
  const originalFetch = globalThis.fetch;
  t.after(() => { bindLibrary(); globalThis.fetch = originalFetch; store.close(); rmSync(folder, { recursive: true, force: true }); });
  bindLibrary(library);
  type Packet = { baseVersion: number; operationId: string; body: Item["body"] };
  const writes: Packet[] = [];
  const all: { path: string; method: string }[] = [];
  let loseAfterWrite: "body" | "receipt" | undefined, loseRead: typeof loseAfterWrite = undefined;
  let raceSource = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname = url.pathname.slice(apiPrefix.length);
    const path = url.pathname;
    const method = init?.method ?? "GET";
    all.push({ path, method });
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    const privateRequest = path.startsWith(itemsRoute + "/work-");
    if (privateRequest) assert.equal(headers.get(intervalMatrixWorkHeader), linkedMatrixWorkMode);
    if (path === itemsRoute + "/" + nativeId) assert.equal(headers.get(intervalMatrixWorkHeader), null);
    if (method === "PUT") {
      assert.ok(privateRequest);
      const packet = JSON.parse(String(init?.body)) as Packet;
      assert.deepEqual(Object.keys(packet).sort(), ["baseVersion", "body", "operationId"]);
      writes.push(packet);
      if (raceSource) {
        raceSource = false;
        store.save({ id: nativeId, baseVersion: 1, operationId: "peer-linked-original-v2",
          body: { ...native.body, document: raw + " " } });
      }
      const result = await app.request(url, init);
      if (loseAfterWrite) {
        assert.equal(result.status, 200);
        loseRead = loseAfterWrite;
        loseAfterWrite = undefined;
        throw new Error("synthetic committed PUT lost ACK");
      }
      return result;
    }
    if (privateRequest && loseRead && (path.endsWith("/receipt") ? loseRead === "receipt" : loseRead === "body")) {
      loseRead = undefined;
      throw new Error("synthetic lost follow-up read");
    }
    return app.request(url, init);
  };

  const chosen = { library, item: native, originalIndices: [2, 0] };
  const keep = () => true;
  await assert.rejects(prepareGalleryLinkedCopy({ ...chosen, originalIndices: [0] }, keep), /完整连线系列/);
  await assert.rejects(prepareGalleryLinkedCopy({ ...chosen, originalIndices: [0, 0] }, keep), /不重复/);
  let isCurrent = true;
  const cancelled = await prepareGalleryLinkedCopy(chosen, () => isCurrent);
  isCurrent = false;
  await assert.rejects(cancelled.commit(), /已变化/);
  assert.equal(writes.length, 0);

  const previousVisit = await prepareGalleryLinkedCopy(chosen, keep);
  const readsBeforeSwitch = all.length;
  bindLibrary("another-library");
  bindLibrary(library);
  await assert.rejects(previousVisit.commit(), /工作库已切换/);
  assert.equal(all.length, readsBeforeSwitch);
  assert.equal(writes.length, 0);

  const create = await prepareGalleryLinkedCopy(chosen, keep);
  assert.equal(create.id, cancelled.id);
  const userReadsBefore = all.length;
  await assert.rejects(create.verify(), LinkedSaveUnconfirmed);
  assert.ok(all.slice(userReadsBefore).every(x => x.method === "GET"));
  assert.equal(writes.length, 0);

  loseAfterWrite = "body";
  const once = create.commit();
  assert.equal(create.commit(), once);
  await assert.rejects(once, LinkedSaveUnconfirmed);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].operationId, create.operationId);
  assert.equal(store.get(create.id)?.version, 1);
  await assert.rejects(create.commit(), LinkedSaveUnconfirmed);
  const createReadStart = all.length;
  assert.deepEqual(await create.verify(), { id: create.id, version: 1 });
  assert.ok(all.slice(createReadStart).some(x => x.path.endsWith("/receipt")));
  assert.ok(all.slice(createReadStart).every(x => x.method === "GET"));
  assert.equal(writes.length, 1);
  assert.equal(store.get(nativeId)?.body.document, raw);
  const base = await readStudioLinkedItem(library, create.id);
  const original = readLinkedMatrixWorkDocument(base.body.document);
  assert.deepEqual(original.source.originalIndices, [0, 2]);
  assert.deepEqual(projectPublicLinkedMatrixWork(original).points.map(p => [p.x, p.y, p.samples, p.order]),
    [[8, 0, 0, 0], [8, 0, undefined, -2]]);

  const modified = structuredClone(original);
  modified.draft.spec.rows[1].values[0] = 10;
  const editedText = writeLinkedMatrixWorkDocument(modified);
  const edit = prepareStudioLinkedSave(library, base, editedText, "linked-edit-same-name", keep);
  await assert.rejects(edit.verify(), LinkedSaveUnconfirmed);
  assert.equal(writes.length, 1);
  loseAfterWrite = "receipt";
  await assert.rejects(edit.commit(), LinkedSaveUnconfirmed);
  assert.equal(store.get(create.id)?.version, 2);
  const wrongOp = prepareStudioLinkedSave(library, base, editedText, "not-the-operation", keep);
  await assert.rejects(wrongOp.verify(), LinkedSaveUnconfirmed);
  await assert.rejects(wrongOp.commit(), LinkedSaveUnconfirmed);
  assert.equal(writes.length, 2);
  const editReadStart = all.length;
  const good = await edit.verify();
  assert.equal(good.version, 2);
  assert.equal(good.body.document, editedText);
  assert.ok(all.slice(editReadStart).every(x => x.method === "GET"));
  assert.deepEqual(projectPublicLinkedMatrixWork(readLinkedMatrixWorkDocument(good.body.document)).points.map(p => [p.x, p.y, p.samples, p.order]),
    [[8, 0, 0, 0], [10, 0, undefined, -2]]);
  await assert.rejects(edit.commit(), LinkedSaveUnconfirmed);
  const noop = prepareStudioLinkedSave(library, good, editedText, "linked-not-a-change", keep);
  assert.deepEqual(await noop.commit(), good);
  const wrongSamples = structuredClone(modified);
  wrongSamples.draft.spec.rows[0].values[2] = null;
  assert.throws(() => prepareStudioLinkedSave(library, good, writeLinkedMatrixWorkDocument(wrongSamples), "linked-not-coordinates"),
    /不能换绑/);
  assert.equal(writes.length, 2);

  const repeated = await prepareGalleryLinkedCopy({ ...chosen, originalIndices: [0, 2] }, keep);
  assert.equal(repeated.id, create.id);
  assert.deepEqual(await repeated.commit(), { id: create.id, version: 2 });
  assert.equal(writes.length, 2); // Receipted original v1, continue current edited v2.
  raceSource = true;
  const simultaneous = await prepareGalleryLinkedCopy({ ...chosen, originalIndices: [1, 3] }, keep);
  await assert.rejects(simultaneous.commit(), /未写入/);
  assert.equal(writes.length, 3); // Server-side transaction rejected this one PUT.
  assert.equal(store.get(simultaneous.id), null);
  assert.deepEqual(store.history(create.id).map(row => row.version), [2, 1]);
  assert.equal(store.get(nativeId)?.body.document, raw + " ");

  store.trash(create.id, 2, true, library);
  assert.equal(store.get(create.id)?.version, 3);
  const gone = await prepareGalleryLinkedCopy(chosen, keep);
  await assert.rejects(gone.commit(), LinkedSaveUnconfirmed);
  await assert.rejects(readStudioLinkedItem(library, create.id), /不在当前活动目录/);
  assert.equal(writes.length, 3);
});
