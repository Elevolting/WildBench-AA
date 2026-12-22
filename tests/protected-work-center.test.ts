import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { workClient } from "../src/app/builder/studio/work-client";
import { projectWorkPortableEntry } from "../src/app/builder/studio/work-portable-export";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { createProtectedBoxDocument, readProtectedBoxDocument, serializeProtectedBoxDocument } from "../src/shared/charts/protected-box-document";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { readPortable, type Item } from "../src/shared/work-items";

test("real joined Work Center reads the exact protected chart after restore without opening an ordinary write path", async t => {
  const path = mkdtempSync(join(tmpdir(), "m17-protected-center-"));
  const store = new WorkStore(path);
  const library = libraryIdentity(store).id;
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(path, { recursive: true, force: true }); });

  const spec = readChartSpec(JSON.stringify({
    kind: "box", title: "作者初始标题", description: "合成原文", source: "合成测试", referenceUrl: "#",
    measure: { label: "甲".repeat(50), unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false },
    whiskerPercentiles: [12.5, 85],
    rows: [1, 2].map(() => ({ name: "同名", provider: "合成", low: -1, q1: 0, median: 4, q3: 6, high: 6 })),
  }));
  const sourceId = "center-source", targetId = "center-target", ordinaryId = "center-ordinary";
  const document = serializeMatrixFile(editableChartCopy(spec, undefined, (kind, i) => kind + "-center-" + i).draft);
  const source = readMatrixFile(document);
  assert.ok(source.boxTransfer && source.rowIds);
  store.save({ id: sourceId, operationId: "source-v1", baseVersion: 0, body: { id: sourceId, kind: "matrix", document } });
  const first = createProtectedBoxDocument(source, { library, id: sourceId, version: 1 }, [source.rowIds[1]]);
  const initial = serializeProtectedBoxDocument(first);
  const later = structuredClone(first);
  later.document.spec.title = "作者改标题";
  later.document.spec.rows[0].value.median = 5;
  const changed = serializeProtectedBoxDocument(later);
  const setChart = (id: string, document: string, baseVersion = 0) => store.save({
    id, operationId: id + "-seed-" + baseVersion, baseVersion,
    body: { id, kind: "chart", document },
  }, undefined, undefined, library);
  setChart(targetId, initial);
  setChart(targetId, changed, 1);
  setChart(ordinaryId, JSON.stringify(spec));
  const ordinaryBefore = store.get(ordinaryId)!;

  const app = createServerApp({ version: "test", buildId: "m17-work-center-exact" }, null, store);
  bindLibrary(library);
  let apiWrites = 0;
  globalThis.fetch = async (input, init) => {
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), library);
    if (init?.method !== "GET") apiWrites++;
    return app.request(String(input), init);
  };
  const read = await workClient.directory(targetId, "exact");
  assert.equal(read.current?.body.document, changed);
  assert.equal(apiWrites, 0);
  const work = read.items.find(row => row.id === targetId)!;
  const { versions } = await workClient.history(work);
  assert.deepEqual(versions.map(x => x.version), [2, 1]);
  const restored = await workClient.recover(work, 1) as { snapshot: Item };
  assert.equal(restored.snapshot.version, 3);
  const after = await workClient.directory(targetId, "exact");
  assert.deepEqual(after.current, restored.snapshot);
  assert.equal(after.current?.body.document, initial);
  assert.equal(readProtectedBoxDocument(after.current!.body.document).privateOrigin.rows[0].sourceObservation, 2);
  assert.equal(store.history(targetId).find(row => row.version === 2)?.body.document, changed);
  assert.equal(apiWrites, 1);
  assert.deepEqual((await workClient.directory(ordinaryId, "exact")).current, ordinaryBefore);
  assert.throws(() => readPortable(JSON.stringify(after.current)));
  const projected = projectWorkPortableEntry(after.current!);
  assert.equal(projected.visualOnly, true);
  assert.doesNotThrow(() => readPortable(JSON.stringify(projected.entry)));
  assert.equal(JSON.stringify(projected.entry).includes(library), false);
  assert.equal(apiWrites, 1);
});
