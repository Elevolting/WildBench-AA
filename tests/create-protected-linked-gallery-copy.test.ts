import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareProtectedLinkedChartSave, prepareProtectedLinkedChartUndo, ProtectedLinkedChartSaveUnconfirmed,
  protectedLinkedChartEditOperation, readProtectedLinkedChartItem } from "../src/app/builder/chart-library/protected-linked-chart-work";
import { prepareLinkedGalleryReverseCopy } from "../src/app/builder/studio/_matrix/create-protected-linked-gallery-copy";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { intervalChartWorkHeader, linkedChartWorkMode, protectedLinkedChartWorkPrefix } from "../src/shared/charts/chart-work-document";
import { projectPublicLinkedDocument, readProtectedLinkedDocument, serializeProtectedLinkedDocument }
  from "../src/shared/charts/protected-linked-document";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { linkedGalleryTargetInput, linkedGalleryTokens, linkedMatrixWorkMode, makeLinkedMatrixWorkDocument,
  writeLinkedMatrixWorkDocument } from "../src/shared/matrix-linked-work";
import { itemsRoute, type Item } from "../src/shared/work-items";

test("Studio reverse and native Gallery edit/undo use one exact linked PUT each; double lost reads reconcile without resend", async t => {
  const folder = mkdtempSync(join(tmpdir(), "m17-native-linked-gallery-action-"));
  let store = new WorkStore(folder);
  const build = { version: "test", buildId: "native-linked-gallery-action" };
  let app = createApi(build, store);
  const lib = libraryIdentity(store).id;
  const nativeId = "reverse-original-linked";
  const point = { name: "同名", provider: "合成厂" };
  const raw = "\uFEFF" + JSON.stringify({
    kind: "linked", title: "已保存原档位", description: "原作者说明", source: "合成出处", referenceUrl: "#",
    x: { label: "原时延", unit: "ms", format: "number", better: "lower", scale: "linear", reversed: true },
    y: { label: "原质量", unit: "分", format: "number", better: "higher", scale: "linear", reversed: false },
    points: [
      { ...point, series: "甲", x: 3, y: 0, order: 0, samples: 0 }, { ...point, series: "乙", x: 9, y: 0 },
      { ...point, series: "甲", x: 3, y: 0, order: -2 }, { ...point, series: "乙", x: 1, y: 0, samples: 0 },
    ],
  }) + "\n";
  const oldFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = oldFetch; bindLibrary(); store.close(); rmSync(folder, { recursive: true, force: true }); });
  store.save({ id: nativeId, baseVersion: 0, operationId: "original-native", body: { id: nativeId, kind: "chart", document: raw } });
  const matrix = await makeLinkedMatrixWorkDocument({ library: lib, id: nativeId, version: 1, raw }, [0, 1, 2, 3]);
  const forward = linkedGalleryTokens(createHash("sha256").update(linkedGalleryTargetInput(matrix)).digest("hex"));
  const source: Item = { id: forward.id, version: 1, body: { id: forward.id, kind: "matrix", document: writeLinkedMatrixWorkDocument(matrix) } };
  store.save({ id: forward.id, baseVersion: 0, operationId: forward.operationId, body: { ...source.body } }, undefined, undefined, lib);

  bindLibrary(lib);
  type Packet = { baseVersion: number; operationId: string; body: Item["body"] };
  const writes: Packet[] = [];
  const calls: { path: string; method: string }[] = [];
  let loseAfterWrite: "head" | "receipt" | undefined, loseRead: typeof loseAfterWrite = undefined, advanceSource = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname = url.pathname.slice(apiPrefix.length);
    const { pathname: path } = url;
    const method = init?.method ?? "GET";
    calls.push({ path, method });
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), lib);
    if (path === itemsRoute + "/" + source.id) assert.equal(headers.get(intervalMatrixWorkHeader), linkedMatrixWorkMode);
    const target = path.startsWith(itemsRoute + "/" + protectedLinkedChartWorkPrefix);
    if (target) assert.equal(headers.get(intervalChartWorkHeader), linkedChartWorkMode);
    if (target && path.endsWith("/receipt")) assert.equal(headers.get("X-WildBench-Receipt-Kind"), "chart");
    if (method === "PUT") {
      assert.ok(target);
      const packet = JSON.parse(String(init?.body)) as Packet;
      assert.deepEqual(Object.keys(packet).sort(), ["baseVersion", "body", "operationId"]);
      writes.push(packet);
      if (advanceSource) {
        advanceSource = false;
        const peerEdit = structuredClone(matrix);
        peerEdit.draft.spec.rows[0].values[0] = 7;
        store.save({ id: source.id, baseVersion: 1, operationId: "peer-changed-source",
          body: { ...source.body, document: writeLinkedMatrixWorkDocument(peerEdit) } }, undefined, undefined, lib);
      }
      const reply = await app.request(url, init);
      if (loseAfterWrite) {
        assert.equal(reply.status, 200);
        loseRead = loseAfterWrite;
        loseAfterWrite = undefined;
        throw new Error("committed PUT lost its synthetic acknowledgement");
      }
      return reply;
    }
    if (target && loseRead === (path.endsWith("/receipt") ? "receipt" : "head")) {
      loseRead = undefined;
      throw new Error("synthetic follow-up read lost");
    }
    return app.request(url, init);
  };

  const ids = matrix.draft.rowIds!;
  const input = { library: lib, item: source, selectedStableRowIds: [ids[2], ids[0]] };
  const still = () => true;
  await assert.rejects(prepareLinkedGalleryReverseCopy({ ...input, selectedStableRowIds: [ids[0]] }, still), /完整系列/);
  assert.equal(writes.length, 0);
  let valid = true;
  const abandoned = await prepareLinkedGalleryReverseCopy(input, () => valid);
  valid = false;
  await assert.rejects(abandoned.commit(), /已变化/);
  assert.equal(writes.length, 0);

  const made = await prepareLinkedGalleryReverseCopy(input, still);
  assert.equal(made.id, abandoned.id);
  await assert.rejects(made.verify(), ProtectedLinkedChartSaveUnconfirmed);
  assert.equal(writes.length, 0);
  loseAfterWrite = "head";
  const creating = made.commit();
  assert.equal(creating, made.commit());
  await assert.rejects(creating, ProtectedLinkedChartSaveUnconfirmed);
  await assert.rejects(made.commit(), ProtectedLinkedChartSaveUnconfirmed);
  const afterCreation = calls.length;
  assert.deepEqual(await made.verify(), { id: made.id, version: 1 });
  assert.ok(calls.slice(afterCreation).every(x => x.method === "GET"));
  assert.equal(writes.length, 1);
  assert.equal(writes[0].operationId, made.operationId);

  const initial = await readProtectedLinkedChartItem(lib, made.id);
  const doc = readProtectedLinkedDocument(initial.body.document);
  const initialView = projectPublicLinkedDocument(doc);
  assert.deepEqual(initialView.points.map(p => [p.x, p.y, p.samples, p.order]), [[3, 0, 0, 0], [3, 0, undefined, -2]]);
  const update = structuredClone(doc);
  update.document.points[1].x = 5;
  const next = serializeProtectedLinkedDocument(update);
  const opId = await protectedLinkedChartEditOperation(lib, initial, next);
  assert.equal(opId, await protectedLinkedChartEditOperation(lib, initial, next));
  const edit = prepareProtectedLinkedChartSave(lib, initial, next, opId);
  loseAfterWrite = "receipt";
  await assert.rejects(edit.commit(), ProtectedLinkedChartSaveUnconfirmed);
  assert.equal(writes.length, 2);
  const wrong = prepareProtectedLinkedChartSave(lib, initial, next, "other-op");
  await assert.rejects(wrong.verify(), ProtectedLinkedChartSaveUnconfirmed);
  await assert.rejects(wrong.commit(), ProtectedLinkedChartSaveUnconfirmed);
  assert.equal(writes.length, 2);
  const afterEdit = calls.length;
  const saved = await edit.verify();
  assert.ok(calls.slice(afterEdit).every(x => x.method === "GET"));
  assert.equal(saved.version, 2);
  assert.equal(saved.body.document, next);
  assert.deepEqual(projectPublicLinkedDocument(readProtectedLinkedDocument(saved.body.document)).points.map(p => [p.x,p.y]), [[3,0],[5,0]]);
  assert.deepEqual(await (await prepareLinkedGalleryReverseCopy({ ...input, selectedStableRowIds: [ids[0], ids[2]] }, still)).commit(),
    { id: made.id, version: 2 });
  assert.equal(writes.length, 2);

  const freeze = structuredClone(update);
  freeze.privateOrigin.nativeSource.version++;
  assert.throws(() => prepareProtectedLinkedChartSave(lib, saved, serializeProtectedLinkedDocument(freeze), "linked-edit-bad"), /不能改写/);
  assert.throws(() => prepareProtectedLinkedChartUndo(lib, saved, { ...initial, version: 2 }, "linked-undo-old"), /上一个/);
  const undoKey = await protectedLinkedChartEditOperation(lib, saved, initial.body.document);
  const undo = prepareProtectedLinkedChartUndo(lib, saved, initial, undoKey);
  const undone = await undo.commit();
  assert.equal(undone.version, 3);
  assert.equal(undone.body.document, initial.body.document);
  assert.equal(writes.length, 3);
  const unchanged = prepareProtectedLinkedChartSave(lib, undone, undone.body.document, "no-linked-change");
  assert.deepEqual(await unchanged.commit(), undone);
  assert.equal(writes.length, 3);

  const race = await prepareLinkedGalleryReverseCopy({ ...input, selectedStableRowIds: [ids[1], ids[3]] }, still);
  advanceSource = true;
  await assert.rejects(race.commit(), /未写入/);
  assert.equal(writes.length, 4);
  assert.equal(store.get(race.id), null);
  assert.deepEqual(store.history(made.id).map(row => row.version), [3, 2, 1]);
  assert.equal(store.get(nativeId)?.body.document, raw);

  bindLibrary("other-library");
  const beforeWrongJoin = calls.length;
  await assert.rejects(readProtectedLinkedChartItem(lib, made.id), /已变化/);
  assert.equal(calls.length, beforeWrongJoin);
  bindLibrary(lib);
  store.close();
  store = new WorkStore(folder, { create: false });
  app = createApi(build, store);
  assert.equal((await readProtectedLinkedChartItem(lib, made.id)).body.document, initial.body.document);
  assert.equal(writes.length, 4);
});
