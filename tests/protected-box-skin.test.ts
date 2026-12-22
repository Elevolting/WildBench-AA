import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { saveProtectedBoxEdit } from "../src/app/builder/chart-library/save-protected-box-edit";
import { chartBackground } from "../src/app/builder/chart-library/chart-surface";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { createProtectedBoxDocument, projectPublicBoxDocument, readProtectedBoxDocument, serializeProtectedBoxDocument } from "../src/shared/charts/protected-box-document";
import { framePresets } from "../src/shared/figure-frame";
import { withFigureFrame } from "../src/shared/figure-style";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { workClient } from "../src/app/builder/studio/work-client";

test("protected skin and five-number edits share one exact save; undo leaves prior paint, binding and units intact", async t => {
  const path = mkdtempSync(join(tmpdir(), "m17-protected-skin-"));
  const store = new WorkStore(path);
  const originalFetch = globalThis.fetch;
  t.after(() => { bindLibrary(); globalThis.fetch = originalFetch; store.close(); rmSync(path, { recursive: true, force: true }); });
  const library = libraryIdentity(store).id;
  const sourceId = "skin-source", targetId = "skin-target";
  const rows = [0, 4].map(median => ({ name: "同名", provider: "合成", low: -1, q1: 0, median, q3: 6, high: 6 }));
  const spec = readChartSpec(JSON.stringify({
    kind: "box", title: "作者初始标题", description: "合成原文", source: "合成测试", referenceUrl: "#",
    measure: { label: "甲".repeat(50), unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false },
    whiskerPercentiles: [12.5, 85], rows,
  }));
  const document = serializeMatrixFile(editableChartCopy(spec, undefined, (kind, i) => kind + "-skin-" + i).draft);
  const source = readMatrixFile(document);
  assert.ok(source.boxTransfer && source.rowIds);
  store.save({ id: sourceId, operationId: "source-v1", baseVersion: 0, body: { id: sourceId, kind: "matrix", document } });
  const frame = { ...framePresets[0].frame, borderWidth: 2 };
  const initial = createProtectedBoxDocument(source, { id: sourceId, version: 1, library }, source.rowIds, {
    theme: "aa", labelPosition: "auto", paletteMode: "provider", figureStyle: withFigureFrame(undefined, frame),
  });
  const bytes = serializeProtectedBoxDocument(initial);
  store.save({ id: targetId, operationId: "skin-seed", baseVersion: 0,
    body: { id: targetId, kind: "chart", document: bytes } }, undefined, undefined, library);
  const app = createServerApp({ version: "test", buildId: "m17-protected-skin" }, null, store);
  const operations: string[] = [];
  bindLibrary(library);
  globalThis.fetch = async (route, init) => {
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), library);
    operations.push(init?.method ?? "GET");
    return app.request(String(route), init);
  };
  const base = await workClient.read(targetId);
  assert.equal(base.body.document, bytes);
  const next = structuredClone(initial);
  next.document.appearance.theme = "dark";
  next.document.spec.rows[1].value.median = 5;
  const after = await saveProtectedBoxEdit(base, next, library, () => true);
  assert.equal(after.version, 2);
  assert.equal(operations.filter(method => method === "PUT").length, 1);
  const saved = readProtectedBoxDocument(after.body.document);
  assert.equal(saved.document.appearance.theme, "dark");
  assert.deepEqual(saved.document.appearance.figureStyle, initial.document.appearance.figureStyle);
  assert.equal(saved.document.appearance.showRegisteredAxisUnits, undefined);
  assert.deepEqual(saved.privateOrigin, initial.privateOrigin);
  const visual = projectPublicBoxDocument(saved);
  assert.equal(chartBackground(visual.appearance), "#0f172a");
  assert.equal(visual.appearance.showRegisteredAxisUnits, true);
  assert.equal(visual.spec.rows[1].median, 5);
  assert.equal(visual.spec.rows[0].median, 0);
  assert.ok(!JSON.stringify(visual).includes(library));
  assert.equal(store.get(sourceId)?.body.document, document);

  const stale = structuredClone(initial);
  stale.document.appearance.theme = "warm";
  await assert.rejects(() => saveProtectedBoxEdit(base, stale, library, () => true), /版本已变化/);
  assert.equal(operations.filter(method => method === "PUT").length, 1);
  const undone = await saveProtectedBoxEdit(after, initial, library, () => true);
  assert.equal(undone.version, 3);
  assert.equal(undone.body.document, bytes);
  assert.equal(store.history(targetId).find(row => row.version === 2)?.body.document, after.body.document);
  assert.equal(operations.filter(method => method === "PUT").length, 2);
});
