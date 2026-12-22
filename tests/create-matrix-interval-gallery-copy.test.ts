import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readGalleryChartItem } from "../src/app/builder/chart-library/protected-interval-chart-work";
import { createProtectedIntervalGalleryCopy } from "../src/app/builder/studio/_matrix/create-matrix-interval-gallery-copy";
import { readStudioIntervalMatrix } from "../src/app/builder/studio/_matrix/studio-interval-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { intervalChartWorkHeader, intervalChartWorkMode, readChartWorkDocument } from "../src/shared/charts/chart-work-document";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { createProtectedIntervalDocument } from "../src/shared/charts/protected-interval-document";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode, writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";
import { itemsRoute, type Item } from "../src/shared/work-items";

test("real Studio reverse action saves selected exact v3 rows once, verifies a lost response, and refuses a transaction race", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-reverse-interval-action-"));
  const store = new WorkStore(dir);
  const app = createApi({ version: "test", buildId: "matrix-interval-gallery-copy" }, store);
  const library = libraryIdentity(store).id, source = { library, id: "studio-v3-source", version: 1 };
  const native = readChartSpec(JSON.stringify({
    kind: "interval", title: "合成区间", description: "作者原话", source: "合成资料", referenceUrl: "#",
    measure: { label: "甲".repeat(55), unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    rows: [
      { name: "同名", provider: "同厂", low: -2, value: 0, high: 8, samples: 0, rankRange: "并列 2–4" },
      { name: "同名", provider: "同厂", low: -2, value: 0, high: 8, samples: null, rankRange: "第5-7（开放）" },
    ],
  }));
  if (native.kind !== "interval") throw new Error("fixture");
  const { payload } = planEditableIntervalMatrixCopy(native, undefined, (type, i) => type + "-stable-" + i);
  const raw = writeIntervalMatrixWorkDocument(payload);
  const sourceBody = { id: source.id, kind: "matrix", document: raw } as const;
  store.save({ id: source.id, body: sourceBody, baseVersion: 0, operationId: "source-v1" }, undefined, undefined, library);
  const copy = readStudioIntervalMatrix(raw);
  const selection = (rows: string[]) => ({ rows, expected: createProtectedIntervalDocument(copy, source, rows) });
  const keep = () => true;
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  bindLibrary(library);
  const writes: { id: string; body: Item["body"]; baseVersion: number; operationId: string }[] = [];
  let drop = true, race = false, receipts = 0, privateReads = 0;
  globalThis.fetch = async (target, options) => {
    const url = new URL(String(target), "http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname = url.pathname.slice(apiPrefix.length);
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    const relative = url.pathname;
    if (options?.method === "PUT") {
      assert.equal(headers.get(intervalChartWorkHeader), intervalChartWorkMode);
      assert.equal(headers.get(intervalMatrixWorkHeader), null);
      const packet = JSON.parse(String(options.body));
      writes.push({ id: packet.body.id, body: packet.body, baseVersion: packet.baseVersion, operationId: packet.operationId });
      if (race) {
        race = false;
        const document = writeIntervalMatrixWorkDocument({ ...payload, draft: { ...payload.draft,
          spec: { ...payload.draft.spec, title: "来源被另一会话先更新" },
        } });
        store.save({ id: source.id, body: { ...sourceBody, document }, baseVersion: 1, operationId: "source-v2" },
          undefined, undefined, library);
      }
      const response = await app.request(url, options);
      if (drop) {
        drop = false;
        assert.equal(response.status, 200);
        throw new Error("synthetic lost PUT acknowledgment");
      }
      return response;
    }
    if (relative === itemsRoute + "/" + source.id) assert.equal(headers.get(intervalMatrixWorkHeader), intervalMatrixWorkMode);
    if (relative.endsWith("/receipt")) {
      assert.equal(headers.get("X-WildBench-Receipt-Kind"), "chart");
      assert.equal(headers.get(intervalChartWorkHeader), intervalChartWorkMode);
      receipts++;
    } else if (relative.startsWith(itemsRoute + "/work-")) {
      assert.equal(headers.get(intervalChartWorkHeader), intervalChartWorkMode);
      privateReads++;
    }
    return app.request(url, options);
  };

  const a = "row-stable-0", b = "row-stable-1";
  const clicked = selection([b]);
  const incorrect = structuredClone(clicked);
  incorrect.expected.privateOrigin.rows[0].originalRankRange = "伪造原名次";
  await assert.rejects(createProtectedIntervalGalleryCopy(source, incorrect, keep), /与已保存矩阵不同/);
  await assert.rejects(createProtectedIntervalGalleryCopy(source, { ...clicked, rows: [a] }, keep), /框选不一致/);
  assert.equal(writes.length, 0);
  const saved = await createProtectedIntervalGalleryCopy(source, clicked, keep);
  assert.equal(saved.version, 1);
  assert.equal(writes.length, 1);
  assert.equal(receipts, 1);
  assert.equal(privateReads, 1);
  assert.equal(writes[0].id, saved.id);
  assert.equal(writes[0].baseVersion, 0);
  assert.match(writes[0].operationId, /^matrix-interval-[a-f0-9]{64}$/);
  assert.equal(writes[0].body.document, store.get(saved.id)?.body.document);
  const project = (item: Item) => {
    const doc = readChartWorkDocument(item.body.document);
    if (doc.kind !== "protected-interval") throw new Error("expected protected interval");
    return {
      origin: doc.protectedDocument.privateOrigin.rows.map(row => [row.sourceRowId, row.sourceObservation]),
      visible: doc.visual.spec.rows.map(row => [row.value, row.samples, row.rankRange]),
    };
  };
  assert.deepEqual(project(await readGalleryChartItem(library, saved.id)),
    { origin: [[b, 2]], visible: [[0, null, "第5-7（开放）"]] });
  assert.deepEqual(await createProtectedIntervalGalleryCopy(source, clicked, keep), saved);
  assert.equal(writes.length, 1);
  const first = await createProtectedIntervalGalleryCopy(source, selection([a]), keep);
  assert.notEqual(first.id, saved.id);
  assert.deepEqual(project(await readGalleryChartItem(library, first.id)),
    { origin: [[a, 1]], visible: [[0, 0, "并列 2–4"]] });
  assert.equal(store.get(source.id)?.body.document, raw);
  assert.equal(writes.length, 2);
  assert.equal(store.history(saved.id).length, 1);

  race = true;
  await assert.rejects(createProtectedIntervalGalleryCopy(source, selection([b, a]), keep), /没有写入/);
  assert.equal(writes.length, 3);
  assert.equal(store.get(writes[2].id), null);
  assert.equal(store.history(source.id).length, 2);
  assert.deepEqual(await createProtectedIntervalGalleryCopy(source, clicked, keep), saved);
  assert.equal(writes.length, 3); // Recover already-created exact target without touching newer source.
  bindLibrary("different-library");
  await assert.rejects(createProtectedIntervalGalleryCopy(source, clicked, keep), /工作库/);
  assert.equal(writes.length, 3);
});
