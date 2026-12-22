import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { projectWorkPortableEntry } from "../src/app/builder/studio/work-portable-export";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { intervalChartWorkHeader, intervalChartWorkMode } from "../src/shared/charts/chart-work-document";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { createProtectedIntervalDocument, serializeProtectedIntervalDocument } from "../src/shared/charts/protected-interval-document";
import { writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";
import { itemsRoute, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

test("native protected interval chart exposes only intended summary, receipt and portable data", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-interval-public-boundary-"));
  const store = new WorkStore(dir);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const library = libraryIdentity(store).id;
  const sourceId = "interval-matrix-private-origin";
  const id = "interval-chart-public-target";
  const app = createApi({ version: "test", buildId: "m17-private-interval-public-boundary" }, store);
  const source = readChartSpec(JSON.stringify({
    kind: "interval", title: "区间作者标题", description: "作者自己写的话", source: "合成公开出处", referenceUrl: "#",
    measure: { label: "原延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false },
    rows: [
      { name: "同名", provider: "同厂", low: -2, value: 0, high: 5, samples: 0, rankRange: "并列 2–4" },
      { name: "同名", provider: "同厂", low: -2, value: 0, high: 5, samples: null, rankRange: "第5-7（开放）" },
    ],
  }));
  if (source.kind !== "interval") throw new TypeError("fixture");
  const { payload } = planEditableIntervalMatrixCopy(source, undefined, (axis, i) => "private-" + axis + "-" + i);
  const matrix = writeIntervalMatrixWorkDocument(payload);
  store.save({ id: sourceId, body: { id: sourceId, kind: "matrix", document: matrix }, baseVersion: 0, operationId: "seed" },
    undefined, undefined, library);
  const selected = payload.draft.rowIds!;
  const protectedChart = createProtectedIntervalDocument({ ...payload.draft, intervalTransfer: payload.intervalTransfer },
    { library, id: sourceId, version: 1 }, selected);
  const privateDocument = serializeProtectedIntervalDocument(protectedChart);
  const body = { id, kind: "chart", document: privateDocument };
  const route = "http://localhost" + itemsRoute + "/" + id;
  const joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const privileged = { ...joined, [intervalChartWorkHeader]: intervalChartWorkMode };
  const get = (suffix: string, headers: Record<string, string>) => app.request(route + suffix, { headers });
  const write = (method: string, suffix: string, headers: Record<string, string>, data: object) =>
    app.request(route + suffix, { method, headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const privateMarkers = ["privateOrigin", "sourceColumns", "sourceObservation", "sourceRowId", "targetRowId",
    "originalRankRange", "wildbench-protected-interval", sourceId, library, ...selected, ...payload.draft.columnIds!];
  function noPrivate(value: unknown) {
    const raw = JSON.stringify(value);
    for (const marker of privateMarkers) assert.equal(raw.includes(marker), false, marker);
  }
  const created = await write("PUT", "", privileged, { body, baseVersion: 0, operationId: "independent-reverse" });
  assert.equal(created.status, 200);
  const initial = (await created.json() as { snapshot: Item }).snapshot;
  assert.equal(initial.body.document, privateDocument);
  assert.equal(store.get(sourceId)?.body.document, matrix);

  const directory = await app.request("http://localhost" + itemsRoute, { headers: sampleHeaders });
  assert.equal(directory.status, 200);
  const { items } = await directory.json();
  const summary = items.find((row: { id: string }) => row.id === id);
  assert.deepEqual([summary.title, summary.count, summary.version, summary.kind], [source.title, 2, 1, "chart"]);
  assert.deepEqual(Object.keys(summary).sort(), ["id", "title", "count", "version", "kind", "updatedAt", "trashed", "lastOpened"].sort());
  noPrivate(summary); // The source itself is a separate ordinary catalog entry.

  const metadata = await (await get("/metadata", joined)).json();
  noPrivate(metadata);
  const proof = await get("/receipt", { ...joined, "X-WildBench-Receipt-Kind": "chart", "X-WildBench-Operation": "independent-reverse" });
  assert.equal(proof.status, 200);
  assert.deepEqual(await proof.json(), { version: 1, acceptedVersion: 1 });
  assert.equal((await get("/receipt", { ...sampleHeaders, "X-WildBench-Receipt-Kind": "chart",
    "X-WildBench-Operation": "independent-reverse" })).status, 403);
  for (const endpoint of ["/publications", "/publications/1", "/publications/1/reviews"]) {
    const response = await get(endpoint, joined);
    assert.equal(response.status, 404, endpoint);
    noPrivate(await response.json());
  }
  const publish = await write("POST", "/publications", joined, { baseVersion: 1 });
  assert.equal(publish.status, 404);
  noPrivate(await publish.json());
  // A protected write using a stale expected version must not echo the raw
  // current document through the generic conflict response.
  const conflict = await write("PUT", "", privileged, { body, baseVersion: 2, operationId: "wrong-head" });
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), { error: "VERSION_CONFLICT" });
  const cross = await get("", { ...privileged, "X-WildBench-Library": "another-library" });
  assert.equal(cross.status, 409);
  assert.deepEqual(await cross.json(), { error: "LIBRARY_CHANGED" });
  for (const endpoint of ["", "/history"]) {
    const ordinary = await get(endpoint, joined);
    assert.equal(ordinary.status, 403);
    noPrivate(await ordinary.json());
  }
  const history = await get("/history", privileged);
  assert.equal(history.status, 200);
  const { versions } = await history.json();
  assert.deepEqual(versions.map((item: { version: number }) => item.version), [1]);
  noPrivate(versions);

  const portable = projectWorkPortableEntry(initial);
  assert.equal(portable.visualOnly, true);
  noPrivate(portable.entry);
  const visual = readChartDocument((readPortable(JSON.stringify(portable.entry)) as Item).body.document).spec;
  assert.equal(visual.kind, "interval");
  if (visual.kind !== "interval") throw new TypeError("fixture");
  assert.deepEqual(visual.rows.map(row => [row.value, row.samples, row.rankRange]), [[0, 0, "并列 2–4"], [0, null, "第5-7（开放）"]]);
  assert.deepEqual(store.history(id).map(row => row.version), [1]);
});
