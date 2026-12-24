import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { applyCalibrationPanelEdits, calibrationPanelCohorts, calibrationPanelPage, CalibrationPanelInputError,
  exportCalibrationDerivedJson } from "../src/app/builder/studio/_matrix/studio-calibration-panel-model";
import { readStudioCalibrationItem, saveStudioCalibrationItem } from "../src/app/builder/studio/_matrix/studio-calibration-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { createCalibrationSnapshot, projectCalibrationSnapshot, serializeCalibrationSnapshot } from "../src/shared/charts/calibration-snapshot";
import { calibrationGalleryTargetInput, calibrationGalleryTokens, calibrationMatrixWorkMode, calibrationSourceUtf8,
  readCalibrationMatrixWorkDocument } from "../src/shared/matrix-calibration-work";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";

const id = "src-panel-private-calibration";
const row = { name: "同名", provider: "同厂", series: "系列甲" };
const sourceText = JSON.stringify({
  kind: "calibration", title: "合成校准", description: "作者原文", source: "原始资料", referenceUrl: "#",
  x: { label: "原置信度", unit: "%", format: "percent", scale: "linear", better: "higher", reversed: false },
  y: { label: "原正确率", unit: "%", format: "percent", scale: "linear", better: "higher", reversed: true },
  calibrationObservations: Array.from({ length: 42 }, (_, i) => ({ ...row, benchmark: i % 2 ? "基准乙" : "基准甲",
    confidence: 0, correct: i === 0 ? null : i % 2 !== 0 })),
});
const sha = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");
function fixture(library = "only-private-panel-library") {
  return createCalibrationSnapshot(sourceText, { id, version: 1, library, rawSha256: sha(calibrationSourceUtf8(sourceText)) },
    { mode: "series", firstObservations: [1] });
}

test("actual second page stages values by stable source ID, keeps originals and preserves all 42 observations", () => {
  const base = fixture();
  const second = calibrationPanelPage(base, 1), last = calibrationPanelPage(base, 99);
  assert.deepEqual([second.total, second.start, second.end], [42, 20, 40]);
  assert.deepEqual([last.page, last.start, last.end, last.rows.length], [2, 40, 42, 2]);
  const edit = applyCalibrationPanelEdits(base, new Map([
    [second.rows[1].rowId, { confidence: "0.55", result: "refused" }],
    [last.rows[0].rowId, { confidence: "0", result: "incorrect" }],
  ]));
  const reopened = readCalibrationMatrixWorkDocument(serializeCalibrationSnapshot(edit));
  assert.equal(reopened.observations.length, 42);
  assert.equal(reopened.observations[21].sourceOrdinal, 22);
  assert.deepEqual(reopened.observations[21].captured, { confidence: 0, correct: true });
  assert.deepEqual(reopened.observations[21].current, { confidence: .55, correct: null });
  assert.deepEqual(reopened.observations[0].current, { confidence: 0, correct: null });
  assert.deepEqual(calibrationPanelCohorts(reopened).map(group => [group.total, group.answered, group.refused, group.currentAnswered]),
    [[21, 20, 1, 20], [21, 21, 0, 20]]);
  for (const bad of ["", "-0", "−0", "1.6", "55%"]) assert.throws(() =>
    applyCalibrationPanelEdits(base, new Map([[second.rows[1].rowId, { confidence: bad }]])),
    (error: unknown) => error instanceof CalibrationPanelInputError && error.sourceOrdinal === 22 && error.field === "confidence");
  const same = applyCalibrationPanelEdits(base, new Map([[second.rows[1].rowId, { confidence: "0.0" }]]));
  assert.equal(serializeCalibrationSnapshot(same), serializeCalibrationSnapshot(base));

  const publicJson = exportCalibrationDerivedJson(projectCalibrationSnapshot(reopened));
  assert.equal(readChartDocument(publicJson).spec.kind, "calibration");
  for (const token of ["private-panel", id, "benchmark", "captured", "sourceOrdinal", "calibrationObservations", "rawSha256"]) {
    assert.equal(publicJson.includes(token), false, token);
  }
  const withoutBins = applyCalibrationPanelEdits(base, new Map(base.observations.map(row => [row.rowId, { result: "refused" }])));
  assert.throws(() => exportCalibrationDerivedJson(projectCalibrationSnapshot(withoutBins)), /没有达到条件/);
  assert.equal(readCalibrationMatrixWorkDocument(serializeCalibrationSnapshot(withoutBins)).observations.length, 42);
});

test("panel-shaped second-page edit and undo hit the actual Hono/SQLite work route, with invalid and numeric no-op values making zero writes", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-calibration-panel-"));
  const store = new WorkStore(dir);
  const app = createApi({ version: "test", buildId: "calibration-studio-panel" }, store);
  const library = libraryIdentity(store).id;
  store.save({ id, body: { id, kind: "chart", document: sourceText }, baseVersion: 0, operationId: "seed-native" });
  const original = fixture(library), raw = serializeCalibrationSnapshot(original);
  const { id: target, operationId } = calibrationGalleryTokens(sha(calibrationGalleryTargetInput(raw)));
  store.save({ id: target, body: { id: target, kind: "matrix", document: raw }, baseVersion: 0, operationId },
    undefined, undefined, library);
  bindLibrary(library);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const writes: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    url.pathname = url.pathname.slice(apiPrefix.length);
    if (init?.method === "PUT") {
      assert.equal(new Headers(init.headers).get(intervalMatrixWorkHeader), calibrationMatrixWorkMode);
      writes.push(JSON.parse(String(init.body)).operationId);
    }
    return app.request(url, init);
  };
  const accepted = await readStudioCalibrationItem(library, target);
  const row22 = calibrationPanelPage(original, 1).rows[1];
  assert.throws(() => applyCalibrationPanelEdits(original, new Map([[row22.rowId, { confidence: "" }]])), CalibrationPanelInputError);
  const noChange = await saveStudioCalibrationItem(library, accepted,
    applyCalibrationPanelEdits(original, new Map([[row22.rowId, { confidence: "0.0" }]])), "numeric-no-change");
  assert.deepEqual(noChange, accepted);
  assert.deepEqual(writes, []);
  // Leave and rejoin the same library while the real pre-write GET is in flight.
  const stale = saveStudioCalibrationItem(library, accepted,
    applyCalibrationPanelEdits(original, new Map([[row22.rowId, { confidence: ".65" }]])), "calibration-previous-visit");
  bindLibrary("other-library");
  bindLibrary(library);
  await assert.rejects(stale, /已变化/);
  assert.deepEqual(writes, []);
  assert.equal(store.get(target)?.version, 1);
  const changed = await saveStudioCalibrationItem(library, accepted,
    applyCalibrationPanelEdits(original, new Map([[row22.rowId, { confidence: ".55", result: "incorrect" }]])), "page-two-edit");
  assert.equal(changed.version, 2);
  assert.deepEqual(readCalibrationMatrixWorkDocument(changed.body.document).observations[21].current, { confidence: .55, correct: false });
  const undone = await saveStudioCalibrationItem(library, changed, original, "undo-page-two-edit");
  assert.equal(undone.version, 3);
  assert.equal(undone.body.document, raw);
  assert.equal((await readStudioCalibrationItem(library, target)).body.document, raw);
  assert.equal(store.get(id)?.body.document, sourceText);
  assert.deepEqual(writes, ["page-two-edit", "undo-page-two-edit"]);
});
