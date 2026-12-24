import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { prepareGalleryRawMetricCopy } from "../src/app/builder/chart-library/create-raw-metric-editable-copy";
import { inspectRawMetricCopy, prepareRawMetricCopyConfirmation, prepareRawMetricEditorInputs } from "../src/app/builder/raw-metric-matrix-browser-model";
import { prepareStudioRawMetricSave, rawMetricEditOperation, RawMetricSaveUnconfirmed, readStudioRawMetricItem }
  from "../src/app/builder/studio/_matrix/studio-raw-metric-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { rawMetricMatrixWorkMode, rawMetricMatrixWorkPrefix } from "../src/shared/matrix-raw-metric-work";
import { projectPublicRawMetricMatrixWork, readRawMetricMatrixWorkDocument, restoreRawMetricMatrixWork }
  from "../src/shared/charts/raw-metric-matrix-work";
import { itemsRoute, type Item } from "../src/shared/work-items";

test("exact Gallery confirmation reaches both native raw modes once; ambiguous create/edit receipts are reads only and undo survives cold open", async t => {
  const folder = mkdtempSync(join(tmpdir(), "m17-gallery-joined-raw-"));
  let store = new WorkStore(folder);
  const build = { version: "test", buildId: "m17-raw-metric-actions" };
  let app = createApi(build, store);
  const lib = libraryIdentity(store).id;
  const oldFetch = globalThis.fetch;
  t.after(() => { bindLibrary(); globalThis.fetch = oldFetch; store.close(); rmSync(folder, { recursive: true, force: true }); });
  bindLibrary(lib);
  const writes: { operationId: string; body: Item["body"]; baseVersion: number }[] = [];
  let calls: string[] = [];
  let loss: "detail" | "receipt" | undefined, nextLostRead: typeof loss = undefined;
  let moving: Item | undefined;
  let selectionFresh = true, invalidateAfterSubmit = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname = url.pathname.slice(apiPrefix.length);
    const { pathname } = url;
    const method = init?.method ?? "GET";
    calls.push(method);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), lib);
    const privatePath = pathname.startsWith(itemsRoute + "/" + rawMetricMatrixWorkPrefix);
    if (privatePath) assert.equal(headers.get(intervalMatrixWorkHeader), rawMetricMatrixWorkMode);
    if (pathname.endsWith("/receipt")) assert.equal(headers.get("X-WildBench-Receipt-Kind"), null);
    if (method === "PUT") {
      assert.ok(privatePath);
      const packet = JSON.parse(String(init?.body));
      assert.deepEqual(Object.keys(packet).sort(), ["baseVersion", "body", "operationId"]);
      writes.push(packet);
      if (moving) {
        const source = moving;
        moving = undefined;
        store.save({ id: source.id, baseVersion: source.version, operationId: "peer-source-" + source.id,
          body: { ...source.body, document: source.body.document + " " } });
      }
      const reply = await app.request(url, init);
      if (invalidateAfterSubmit) { invalidateAfterSubmit = false; selectionFresh = false; }
      if (loss) {
        assert.equal(reply.status, 200);
        nextLostRead = loss; loss = undefined;
        throw new Error("synthetic committed PUT lost its ACK");
      }
      return reply;
    }
    if (privatePath && nextLostRead === (pathname.endsWith("/receipt") ? "receipt" : "detail")) {
      nextLostRead = undefined;
      throw new Error("synthetic follow-up read lost");
    }
    return app.request(url, init);
  };

  const saved: { id: string; wire: string }[] = [];
  let exactWrites = 0;
  const still = () => true;
  for (const kind of ["rank-correlation", "ternary"] as const) {
    const id = "source-raw-" + kind;
    const measure = { format: "number", scale: "linear", better: "higher", reversed: false, unit: "单位" };
    const axis = kind === "ternary" ? { ...measure, componentOf: "实际总量" } : measure;
    const same = { name: "同名", provider: "合成厂", group: "组" };
    const raw = "\uFEFF" + JSON.stringify({ kind, title: "原图", description: "作者原说明", source: "合成来源", referenceUrl: "#",
      measures: [{ ...axis, label: "甲" }, { ...axis, label: "乙" }, { ...axis, label: "丙" }],
      rows: [{ ...same, values: [0, null, 0] }, { ...same, values: [0, 0, 0] }, { ...same, values: [2, 3, 5] }] }) + "\n";
    const source: Item = { id, version: 1, body: { id, kind: "chart", document: raw } };
    store.save({ id, body: { ...source.body }, baseVersion: 0, operationId: "seed-" + kind });
    const roster = inspectRawMetricCopy(lib, source);
    const confirmation = await prepareRawMetricCopyConfirmation(roster, [1, 0]);
    await assert.rejects(prepareGalleryRawMetricCopy({ ...confirmation, originalIndices: [2, 0] }, still), /稳定框选不同/);
    let holding = true;
    const canceled = await prepareGalleryRawMetricCopy(confirmation, () => holding);
    holding = false;
    await assert.rejects(canceled.commit(), /已变化/);
    assert.equal(writes.length, exactWrites);

    const intent = await prepareGalleryRawMetricCopy(confirmation, still);
    await assert.rejects(intent.verify(), RawMetricSaveUnconfirmed);
    loss = "detail";
    const one = intent.commit();
    assert.equal(intent.commit(), one);
    await assert.rejects(one, RawMetricSaveUnconfirmed);
    await assert.rejects(intent.commit(), RawMetricSaveUnconfirmed);
    exactWrites++;
    assert.equal(writes.length, exactWrites);
    calls = [];
    assert.deepEqual(await intent.verify(), { id: intent.id, version: 1 });
    assert.ok(calls.every(m => m === "GET"));

    const initial = await readStudioRawMetricItem(lib, intent.id);
    const data = readRawMetricMatrixWorkDocument(initial.body.document);
    const result = prepareRawMetricEditorInputs(initial.body.document, [
      { rowId: data.rows[0].rowId, columnId: data.columnIds[1], input: { kind: "number", text: "0" } },
      { rowId: data.rows[1].rowId, columnId: data.columnIds[1], input: { kind: "missing" } },
    ]);
    if (result.kind !== "ready") assert.fail(JSON.stringify(result));
    const operation = await rawMetricEditOperation(lib, initial, result.wire);
    assert.equal(operation, await rawMetricEditOperation(lib, initial, result.wire));
    const edit = prepareStudioRawMetricSave(lib, initial, result.wire, operation);
    loss = "receipt";
    await assert.rejects(edit.commit(), RawMetricSaveUnconfirmed);
    exactWrites++;
    calls = [];
    const updated = await edit.verify();
    assert.equal(updated.version, 2);
    assert.ok(calls.every(m => m === "GET"));
    assert.deepEqual(projectPublicRawMetricMatrixWork(readRawMetricMatrixWorkDocument(updated.body.document)).rows.map(r => r.values),
      [[0, 0, 0], [0, null, 0]]);
    assert.equal(writes.length, exactWrites);
    const revisit = await prepareGalleryRawMetricCopy(confirmation, still);
    assert.deepEqual(await revisit.commit(), { id: intent.id, version: 2 });
    assert.equal(writes.length, exactWrites);

    const undoneWire = restoreRawMetricMatrixWork(updated.body.document, initial.body.document);
    const restoreOp = await rawMetricEditOperation(lib, updated, undoneWire);
    const undone = await prepareStudioRawMetricSave(lib, updated, undoneWire, restoreOp).commit();
    assert.equal(undone.version, 3);
    assert.equal(undone.body.document, initial.body.document);
    exactWrites++;
    const noChange = await prepareStudioRawMetricSave(lib, undone, undoneWire, restoreOp).commit();
    assert.equal(noChange.version, 3);
    assert.equal(writes.length, exactWrites);
    assert.deepEqual(store.history(intent.id).map(v => v.version), [3, 2, 1]);

    const lostFreshness = await prepareGalleryRawMetricCopy(await prepareRawMetricCopyConfirmation(roster, [2]), () => selectionFresh);
    invalidateAfterSubmit = true;
    loss = "detail";
    await assert.rejects(lostFreshness.commit(), RawMetricSaveUnconfirmed);
    exactWrites++;
    assert.equal(selectionFresh, false);
    assert.equal(store.get(lostFreshness.id)?.version, 1);
    assert.equal(writes.length, exactWrites);
    // The same dialog may only verify the original attempt; a missing second
    // read does not release the write lock or require first reselecting rows.
    selectionFresh = true;
    calls = [];
    await assert.rejects(lostFreshness.verify(), RawMetricSaveUnconfirmed);
    assert.deepEqual(await lostFreshness.verify(), { id: lostFreshness.id, version: 1 });
    assert.ok(calls.every(method => method === "GET"));
    assert.equal(writes.length, exactWrites);

    const racing = await prepareGalleryRawMetricCopy(await prepareRawMetricCopyConfirmation(roster, [0]), still);
    moving = source;
    await assert.rejects(racing.commit(), /未写入/);
    exactWrites++;
    assert.equal(store.get(racing.id), null);
    saved.push({ id: intent.id, wire: initial.body.document });
  }
  store.close();
  store = new WorkStore(folder, { create: false });
  app = createApi(build, store);
  for (const data of saved) assert.equal((await readStudioRawMetricItem(lib, data.id)).body.document, data.wire);
  assert.equal(writes.length, exactWrites);
});
