import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createGalleryCalibrationCopy, GalleryCalibrationUnconfirmed, verifyGalleryCalibrationCopy }
  from "../src/app/builder/chart-library/create-calibration-editable-copy";
import { CalibrationSaveUnconfirmed, readStudioCalibrationItem, saveStudioCalibrationItem, verifyStudioCalibrationSave }
  from "../src/app/builder/studio/_matrix/studio-calibration-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { apiPrefix } from "../src/shared/import-api";
import { calibrationMatrixWorkMode, readCalibrationMatrixWorkDocument } from "../src/shared/matrix-calibration-work";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { itemsRoute, type Item } from "../src/shared/work-items";

test("real calibration action reconciles lost creation/edit without a second PUT and preserves a same-source edited copy", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-gallery-calibration-"));
  const store = new WorkStore(dir);
  const api = createApi({ version: "test", buildId: "gallery-calibration-action" }, store);
  const library = libraryIdentity(store).id, id = "gallery-native-calibration";
  const row = { name: "同名", provider: "同厂", series: "甲", benchmark: "基准甲" };
  const spec = { kind: "calibration", title: "合成校准", description: "作者原文", source: "合成观测", referenceUrl: "#",
    x: { label: "原置信度", unit: "%", format: "percent", scale: "linear", better: "higher", reversed: false },
    y: { label: "原正确率", unit: "%", format: "percent", scale: "linear", better: "higher", reversed: false },
    calibrationObservations: [
      { ...row, confidence: 0, correct: true },
      { ...row, benchmark: "基准乙", confidence: .08, correct: false },
      { ...row, confidence: 0, correct: null },
      ...Array.from({ length: 18 }, () => ({ ...row, confidence: 0, correct: true })),
      { ...row, series: "乙", confidence: .1, correct: false },
    ],
  };
  const raw = "\uFEFF" + JSON.stringify(spec, null, 2);
  const chart: Item = { id, version: 1, body: { id, kind: "chart", document: raw } };
  store.save({ id, body: { ...chart.body }, baseVersion: 0, operationId: "seed-calibration-1" });
  bindLibrary(library);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const packets: { body: Item["body"]; baseVersion: number; operationId: string }[] = [];
  let loseNext = true, loseNextExactGet = false, race = false;
  let fresh = true, loseFreshnessAfterSubmit = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname = url.pathname.slice(apiPrefix.length);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (init?.method === "PUT") {
      assert.equal(headers.get(intervalMatrixWorkHeader), calibrationMatrixWorkMode);
      const packet = JSON.parse(String(init.body)) as (typeof packets)[number];
      packets.push(packet);
      if (race) {
        race = false;
        store.save({ id, baseVersion: 1, operationId: "peer-calibration-v2", body: { ...chart.body,
          document: JSON.stringify({ ...spec, title: "原图已到 v2" }),
        } });
      }
      const response = await api.request(url, init);
      if (loseFreshnessAfterSubmit) { loseFreshnessAfterSubmit = false; fresh = false; }
      if (loseNext) {
        loseNext = false;
        assert.equal(response.status, 200);
        loseNextExactGet = true;
        throw new Error("synthetic lost PUT acknowledgement");
      }
      return response;
    }
    if (url.pathname.startsWith(itemsRoute + "/work-calibration-")) {
      assert.equal(headers.get(intervalMatrixWorkHeader), calibrationMatrixWorkMode);
      if (!url.pathname.endsWith("/receipt") && loseNextExactGet) {
        loseNextExactGet = false;
        throw new Error("synthetic lost exact head acknowledgement");
      }
    }
    return api.request(url, init);
  };

  const keep = () => true;
  const selection = { library, item: chart, choice: { mode: "series", firstObservations: [1] } } as const;
  const staleCreation = createGalleryCalibrationCopy(selection, keep);
  bindLibrary("other-library");
  bindLibrary(library);
  await assert.rejects(staleCreation, /已变化/);
  assert.equal(packets.length, 0);
  await assert.rejects(verifyGalleryCalibrationCopy(selection, keep), GalleryCalibrationUnconfirmed);
  assert.equal(packets.length, 0);
  await assert.rejects(createGalleryCalibrationCopy({ ...selection, choice: { mode: "series", firstObservations: [2] } }, keep), /所选原系列/);
  assert.equal(packets.length, 0);

  await assert.rejects(createGalleryCalibrationCopy(selection, keep), GalleryCalibrationUnconfirmed);
  assert.equal(packets.length, 1);
  assert.match(packets[0].operationId, /^gallery-calibration-[a-f0-9]{64}$/);
  const created = await verifyGalleryCalibrationCopy(selection, keep);
  assert.deepEqual(created, { id: packets[0].body.id, version: 1, preservedEdits: false });
  assert.equal(packets.length, 1);
  const editBase = await readStudioCalibrationItem(library, created.id);
  const snapshot = readCalibrationMatrixWorkDocument(editBase.body.document);
  assert.deepEqual(snapshot.observations.slice(0, 3).map(value => [value.sourceOrdinal, value.benchmark,
    value.captured.confidence, value.captured.correct]),
  [[1, "基准甲", 0, true], [2, "基准乙", .08, false], [3, "基准甲", 0, null]]);
  assert.equal(snapshot.observations.length, 21);

  const edit = structuredClone(snapshot);
  edit.observations[0].current = { confidence: .1, correct: null };
  const operation = "calibration-edit-lost";
  await assert.rejects(verifyStudioCalibrationSave(library, editBase, edit, operation), CalibrationSaveUnconfirmed);
  assert.equal(packets.length, 1);
  loseNext = true;
  await assert.rejects(saveStudioCalibrationItem(library, editBase, edit, operation), CalibrationSaveUnconfirmed);
  assert.equal(packets.length, 2);
  await assert.rejects(verifyStudioCalibrationSave(library, editBase, edit, "different-edit"), CalibrationSaveUnconfirmed);
  const saved = await verifyStudioCalibrationSave(library, editBase, edit, operation);
  assert.equal(saved.version, 2);
  assert.deepEqual(await saveStudioCalibrationItem(library, editBase, edit, operation), saved);
  assert.equal(packets.length, 2);
  const changed = readCalibrationMatrixWorkDocument(saved.body.document);
  assert.deepEqual(changed.observations[0].captured, { confidence: 0, correct: true });
  assert.deepEqual(changed.observations[0].current, { confidence: .1, correct: null });
  assert.deepEqual(changed.origin, snapshot.origin);

  const reused = await createGalleryCalibrationCopy(selection, keep);
  assert.deepEqual(reused, { id: saved.id, version: 2, preservedEdits: true });
  assert.equal(packets.length, 2);
  const unsupportedEdit = structuredClone(changed);
  unsupportedEdit.observations[0].captured.correct = null;
  await assert.rejects(saveStudioCalibrationItem(library, saved, unsupportedEdit, "forge-original"), /不能更改/);
  assert.equal(packets.length, 2);

  const other = { ...selection, choice: { mode: "series", firstObservations: [22] } } as const;
  loseFreshnessAfterSubmit = true;
  loseNext = true;
  await assert.rejects(createGalleryCalibrationCopy(other, () => fresh), GalleryCalibrationUnconfirmed);
  assert.equal(fresh, false);
  assert.equal(packets.length, 3);
  assert.equal(store.get(packets[2].body.id)?.version, 1);
  await assert.rejects(verifyGalleryCalibrationCopy(other, keep), GalleryCalibrationUnconfirmed);
  assert.deepEqual(await verifyGalleryCalibrationCopy(other, keep), { id: packets[2].body.id, version: 1, preservedEdits: false });
  assert.equal(packets.length, 3);

  race = true;
  await assert.rejects(createGalleryCalibrationCopy({ ...selection, choice: { mode: "benchmarks", firstObservations: [2] } }, keep), /没有写入/);
  assert.equal(packets.length, 4);
  assert.equal(store.get(packets[3].body.id), null);
  assert.equal(store.get(id)?.version, 2);
  assert.deepEqual(await verifyGalleryCalibrationCopy(selection, keep), reused);
  assert.equal(store.get(saved.id)?.body.document, saved.body.document);
  assert.deepEqual(store.history(saved.id).map(row => row.version), [2, 1]);
  assert.equal(packets.length, 4);
});
