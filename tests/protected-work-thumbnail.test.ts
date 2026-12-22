import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { readThumbnail, thumbnailData } from "../src/app/builder/studio/work-thumbnail-data";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { createProtectedBoxDocument, serializeProtectedBoxDocument } from "../src/shared/charts/protected-box-document";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";

test("joined protected thumbnail is a public visual excerpt, never an import or a write", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-protected-thumbnail-"));
  const store = new WorkStore(dir);
  t.after(() => { bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const library = libraryIdentity(store).id;
  const id = "thumbnail-protected-target";
  const sourceId = "thumbnail-private-source";
  const box = readChartSpec(JSON.stringify({
    kind: "box", title: "真实合成题", description: "合成原文", source: "合成测试", referenceUrl: "#",
    measure: { label: "甲".repeat(50), unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false },
    whiskerPercentiles: [12.5, 85],
    rows: [0, 4].map(median => ({ name: "同名", provider: "合成", low: -1, q1: 0, median, q3: 6, high: 6 })),
  }));
  const sourceText = serializeMatrixFile(editableChartCopy(box, undefined, (kind, i) => "private-" + kind + "-" + i).draft);
  const source = readMatrixFile(sourceText);
  assert.ok(source.boxTransfer && source.rowIds && source.columnIds);
  store.save({ id: sourceId, baseVersion: 0, operationId: "seed-source",
    body: { id: sourceId, kind: "matrix", document: sourceText } });
  const envelope = createProtectedBoxDocument(source, { library, id: sourceId, version: 1 }, source.rowIds);
  store.save({ id, baseVersion: 0, operationId: "seed-target",
    body: { id, kind: "chart", document: serializeProtectedBoxDocument(envelope) } }, undefined, undefined, library);
  const before = store.get(id)!;

  const app = createServerApp({ version: "test", buildId: "m17-protected-thumbnail" }, null, store);
  const target = { library, id, version: 1, kind: "chart" } as const;
  const calls: string[] = [];
  const get: typeof fetch = async (input, init) => {
    assert.equal(init?.method, "GET");
    assert.equal(init?.cache, "no-store");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    assert.equal(headers.get("X-WildBench-Thumbnail"), "1");
    const route = String(input);
    calls.push(route);
    return app.request(route, init);
  };
  const signal = new AbortController().signal;
  assert.throws(() => thumbnailData(target, JSON.stringify(before)));
  bindLibrary("another-library");
  await assert.rejects(() => readThumbnail(target, signal, get));
  assert.deepEqual(calls, []);
  bindLibrary(library);
  const preview = await readThumbnail(target, signal, get);
  assert.deepEqual(preview.rows.map(r => [r.name, r.value]), [["同名", 0], ["同名", 4]]);
  assert.match(preview.label, /中位数/);
  const visual = JSON.stringify(preview);
  for (const marker of [library, id, sourceId, ...source.rowIds, ...source.columnIds,
    ...envelope.privateOrigin.rows.map(r => r.targetRowId), "privateOrigin", "sourceRowId", "wildbench-protected-box"]) {
    assert.equal(visual.includes(marker), false, marker);
  }
  const path = "/api/v1/work-items/" + id;
  assert.deepEqual(calls, [path, path + "/metadata"]);
  await assert.rejects(() => readThumbnail(target, signal, async (input, init) => {
    const result = await get(input, init);
    if (String(input).endsWith("/metadata")) {
      const head = await result.json();
      return Response.json({ ...head, version: 2 });
    }
    return result;
  }));
  assert.deepEqual(store.get(id), before);
  assert.equal(store.history(id).length, 1);
  assert.equal(store.get(sourceId)?.body.document, sourceText);
});
