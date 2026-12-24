import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createGalleryQuarterCopy, GalleryQuarterUnconfirmed, verifyGalleryQuarterCopy }
  from "../src/app/builder/chart-library/create-quarter-editable-copy";
import { QuarterSaveUnconfirmed, readStudioQuarterItem, saveStudioQuarterItem, verifyStudioQuarterSave }
  from "../src/app/builder/studio/_matrix/studio-quarter-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { apiPrefix } from "../src/shared/import-api";
import { quarterMatrixWorkMode, readQuarterMatrixWorkDocument } from "../src/shared/matrix-quarter-work";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { itemsRoute, type Item } from "../src/shared/work-items";

test("real quarter action reconciles lost creation/edit without a second PUT and preserves a same-source edited copy", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-gallery-quarter-"));
  const store = new WorkStore(dir);
  const api = createApi({ version: "test", buildId: "gallery-quarter-action" }, store);
  const library = libraryIdentity(store).id, id = "gallery-native-quarter";
  const q2 = Date.UTC(2026, 3), q4 = Date.UTC(2026, 9);
  const row = { name: "同名", provider: "同厂", series: "甲" };
  const spec = { kind: "quarter", title: "合成季度", description: "原作者文字。", source: "合成观测", referenceUrl: "#",
    x: { label: "日期", format: "date", scale: "linear", better: "higher", reversed: false },
    y: { label: "延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    quarterAggregation: "sum",
    points: [
      { ...row, x: q2 - .25, y: 0, samples: 0, order: 0 },
      { ...row, x: q2, y: 7, order: -1 },
      { ...row, series: "乙", x: q2 + 1, y: 4, samples: 0 },
      { ...row, x: q4, y: 11, samples: 3 },
    ],
  };
  const raw = "\uFEFF" + JSON.stringify(spec, null, 2);
  const chart: Item = { id, version: 1, body: { id, kind: "chart", document: raw } };
  store.save({ id, body: { ...chart.body }, baseVersion: 0, operationId: "seed-quarter-1" });
  bindLibrary(library);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const packets: { body: Item["body"]; baseVersion: number; operationId: string }[] = [];
  let loseNext = true, loseNextExactGet = false, race = false;
  let selectedFresh = true, loseFreshnessAfterSubmit = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname = url.pathname.slice(apiPrefix.length);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (init?.method === "PUT") {
      assert.equal(headers.get(intervalMatrixWorkHeader), quarterMatrixWorkMode);
      const packet = JSON.parse(String(init.body)) as (typeof packets)[number];
      packets.push(packet);
      if (race) {
        race = false;
        store.save({ id, baseVersion: 1, operationId: "peer-quarter-v2", body: { ...chart.body,
          document: JSON.stringify({ ...spec, title: "原图已到 v2" }),
        } });
      }
      const response = await api.request(url, init);
      if (loseFreshnessAfterSubmit) { loseFreshnessAfterSubmit = false; selectedFresh = false; }
      if (loseNext) {
        loseNext = false;
        assert.equal(response.status, 200);
        loseNextExactGet = true;
        throw new Error("synthetic lost PUT acknowledgement");
      }
      return response;
    }
    if (url.pathname.startsWith(itemsRoute + "/work-quarter-")) {
      assert.equal(headers.get(intervalMatrixWorkHeader), quarterMatrixWorkMode);
      if (!url.pathname.endsWith("/receipt") && loseNextExactGet) {
        loseNextExactGet = false;
        throw new Error("synthetic lost exact head acknowledgement");
      }
    }
    return api.request(url, init);
  };

  const keep = () => true;
  const selection = { library, item: chart, choice: { mode: "series", firstObservations: [1] } } as const;
  const staleCreation = createGalleryQuarterCopy(selection, keep);
  bindLibrary("other-library");
  bindLibrary(library);
  await assert.rejects(staleCreation, /已变化/);
  assert.equal(packets.length, 0);
  await assert.rejects(verifyGalleryQuarterCopy(selection, keep), GalleryQuarterUnconfirmed);
  assert.equal(packets.length, 0);
  await assert.rejects(createGalleryQuarterCopy({ ...selection, choice: { mode: "series", firstObservations: [2] } }, keep), /完整季度组已变化/);
  assert.equal(packets.length, 0);

  await assert.rejects(createGalleryQuarterCopy(selection, keep), GalleryQuarterUnconfirmed);
  assert.equal(packets.length, 1);
  assert.match(packets[0].operationId, /^gallery-quarter-[a-f0-9]{64}$/);
  const created = await verifyGalleryQuarterCopy(selection, keep);
  assert.deepEqual(created, { id: packets[0].body.id, version: 1, preservedEdits: false });
  assert.equal(packets.length, 1);
  const editBase = await readStudioQuarterItem(library, created.id);
  const snapshot = readQuarterMatrixWorkDocument(editBase.body.document);
  assert.deepEqual(snapshot.observations.map(value => [value.sourceOrdinal, value.utcEpochMs, value.captured]),
    [[1, q2 - .25, { value: 0, samples: 0, order: 0 }], [2, q2, { value: 7, samples: null, order: -1 }],
      [4, q4, { value: 11, samples: 3, order: null }]]);
  await assert.rejects(createGalleryQuarterCopy(selection, () => false), /已变化/);
  assert.equal(packets.length, 1);

  const edit = structuredClone(snapshot);
  edit.observations[0].current = { value: 6, samples: null, order: -2 };
  const operation = "quarter-edit-lost";
  await assert.rejects(verifyStudioQuarterSave(library, editBase, edit, operation), QuarterSaveUnconfirmed);
  assert.equal(packets.length, 1);
  loseNext = true;
  await assert.rejects(saveStudioQuarterItem(library, editBase, edit, operation), QuarterSaveUnconfirmed);
  assert.equal(packets.length, 2);
  await assert.rejects(verifyStudioQuarterSave(library, editBase, edit, "different-edit"), QuarterSaveUnconfirmed);
  const saved = await verifyStudioQuarterSave(library, editBase, edit, operation);
  assert.equal(saved.version, 2);
  assert.deepEqual(await saveStudioQuarterItem(library, editBase, edit, operation), saved);
  assert.equal(packets.length, 2);
  const changed = readQuarterMatrixWorkDocument(saved.body.document);
  assert.deepEqual(changed.observations[0].captured, { value: 0, samples: 0, order: 0 });
  assert.deepEqual(changed.observations[0].current, { value: 6, samples: null, order: -2 });
  assert.deepEqual(changed.origin, snapshot.origin);

  assert.deepEqual(await saveStudioQuarterItem(library, saved, changed, "same-current-no-op"), saved);
  assert.equal(packets.length, 2); // An exact no-op is not a new revision.
  const reused = await createGalleryQuarterCopy(selection, keep);
  assert.deepEqual(reused, { id: saved.id, version: 2, preservedEdits: true });
  assert.equal(packets.length, 2);
  const unsupportedEdit = structuredClone(changed);
  unsupportedEdit.observations[0].captured.samples = null;
  await assert.rejects(saveStudioQuarterItem(library, saved, unsupportedEdit, "forge-original"), /不能改写/);
  assert.equal(packets.length, 2);

  const anotherGroup = { ...selection, choice: { mode: "series", firstObservations: [3] } } as const;
  loseFreshnessAfterSubmit = true;
  loseNext = true;
  await assert.rejects(createGalleryQuarterCopy(anotherGroup, () => selectedFresh), GalleryQuarterUnconfirmed);
  assert.equal(selectedFresh, false);
  assert.equal(packets.length, 3);
  assert.equal(store.get(packets[2].body.id)?.version, 1);
  // Reconciliation deliberately does not require the original screen to still
  // match; it reads only with the same library and captured selector.
  await assert.rejects(verifyGalleryQuarterCopy(anotherGroup, keep), GalleryQuarterUnconfirmed);
  assert.deepEqual(await verifyGalleryQuarterCopy(anotherGroup, keep), { id: packets[2].body.id, version: 1, preservedEdits: false });
  assert.equal(packets.length, 3);

  race = true;
  await assert.rejects(createGalleryQuarterCopy({ ...selection, choice: { mode: "quarters", firstObservations: [2] } }, keep), /没有写入/);
  assert.equal(packets.length, 4);
  assert.equal(store.get(packets[3].body.id), null);
  assert.equal(store.get(id)?.version, 2);
  assert.deepEqual(await verifyGalleryQuarterCopy(selection, keep), reused);
  assert.equal(store.get(saved.id)?.body.document, saved.body.document);
  assert.deepEqual(store.history(saved.id).map(row => row.version), [2, 1]);
  assert.equal(packets.length, 4);
});
