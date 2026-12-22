import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createServerApp } from "../src/backend/server";
import { WorkStore, type DatabaseSync } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import type { BoxChartSpec, MetricChartSpec } from "../src/shared/charts/chart-spec";
import type { BoxChartMatrixProvenance } from "../src/shared/charts/matrix-box-projection";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute, normalizeDocument, readPortable } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const spec: BoxChartSpec = {
  kind: "box", title: "同名箱线", description: "合成作者原话", source: "合成出处", referenceUrl: "#",
  measure: { label: "延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false },
  whiskerPercentiles: [15, 85],
  rows: [
    { name: "同名", provider: "合成厂", low: -2, q1: -1, median: 0, q3: 3, high: 5 },
    { name: "同名", provider: "合成厂", low: 1, q1: 2, median: 4, q3: 7, high: 9 },
  ],
};
const privateOrigin: BoxChartMatrixProvenance = {
  source: { library: "synthetic-private-library", id: "synthetic-private-work", version: 7 },
  sourceColumns: { low: "private-low", q1: "private-q1", median: "private-median", q3: "private-q3", high: "private-high" },
  rows: [
    { targetRowId: "target-a", sourceRowId: "private-row-a", sourceObservation: 2, group: "未公开来源甲", publicApi: null },
    { targetRowId: "target-b", sourceRowId: "private-row-b", sourceObservation: 4, group: "未公开来源乙", publicApi: false },
  ],
};

// This tests the existing production boundaries independently of the opt-in codec.
const wire = {
  type: "wildbench-protected-box", version: 1,
  document: { spec: { ...spec, rows: spec.rows.map((value, i) => ({ targetRowId: privateOrigin.rows[i].targetRowId, value })) } },
  privateOrigin,
};
const item = (id: string, document: string) => ({ id, kind: "chart" as const, document });
const portable = (id: string, document: string) => JSON.stringify({ id, version: 1, body: item(id, document) });

test("ordinary chart routes reject nested and flat protected box data before any write, preserving legacy works", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-protected-box-boundaries-"));
  let store: WorkStore | undefined;
  t.after(() => { store?.close(); rmSync(dir, { recursive: true, force: true }); });
  const current = store = new WorkStore(dir);
  const build = { version: "test", buildId: "m17-protected-box-boundaries" };
  const app = createServerApp(build, null, current);
  const route = apiPrefix + itemsRoute;
  // The private-work route now checks joined identity before decoding a protected envelope.
  // Present a real identity so malformed-shape tests still reach the 422 guard.
  const headers = { ...sampleHeaders, "X-WildBench-Library": libraryIdentity(current).id, "Content-Type": "application/json" };
  const ordinary = normalizeDocument("chart", JSON.stringify(spec));
  const oldColumn: MetricChartSpec = {
    kind: "column", title: "旧柱图", description: "原说明", source: "合成出处", referenceUrl: "#",
    measures: [spec.measure], rows: [{ name: "旧行", provider: "合成厂", group: "原组", values: [0], galleryRowId: "col-legacy" }],
  };
  // Validation continues to tolerate other unknown legacy annotations. WorkStore
  // keeps original bytes, whereas the normal chart reader's projection omits them.
  const legacy = [
    ["legacy-box", ordinary],
    ["legacy-dark-box", normalizeDocument("chart", JSON.stringify({
      ...spec, libraryAppearance: { theme: "dark", paletteMode: "provider", labelPosition: "auto" },
    }))],
    ["legacy-column", normalizeDocument("chart", JSON.stringify(oldColumn))],
    ["legacy-extra", JSON.stringify({ ...spec, oldAnnotation: "旧未知字段", rows: spec.rows.map(row => ({ ...row, oldNote: "旧行说明" })) })],
  ] as const;
  assert.equal(normalizeDocument("chart", legacy[3][1]), ordinary);
  assert.equal(readChartDocument(legacy[3][1]).spec.description, "合成作者原话");
  let sequence = 0;
  const put = (id: string, document: string, baseVersion: number) => app.request(route + "/" + id, {
    method: "PUT", headers,
    body: JSON.stringify({ body: item(id, document), baseVersion, operationId: "protected-box-boundary-" + ++sequence }),
  });
  for (const [id, document] of legacy) {
    const response = await put(id, document, 0);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).snapshot.version, 1);
    assert.equal(serializeChartDocument(readChartDocument(document)), id === "legacy-extra" ? ordinary : document);
    assert.deepEqual(readPortable(portable(id, document)), { id, version: 1, body: item(id, document) });
  }

  const sqlite = process.getBuiltinModule("node:sqlite") as {
    DatabaseSync: new (name: string, options: { readOnly: boolean }) => DatabaseSync;
  };
  function snapshot(db: WorkStore) {
    const sql = new sqlite.DatabaseSync(join(dir, "workspace.sqlite"), { readOnly: true });
    try {
      return {
        directory: db.directory(),
        revisions: sql.prepare("SELECT * FROM revisions ORDER BY id, version").all(),
        catalog: sql.prepare("SELECT * FROM work_catalog ORDER BY id").all(),
        metadata: sql.prepare("SELECT * FROM work_metadata ORDER BY id").all(),
      };
    } finally { sql.close(); }
  }

  const before = snapshot(current);
  const { type: omittedType, ...untyped } = wire;
  void omittedType;
  const nested = [wire, untyped, { ...wire, version: 2 }, { ...wire, title: "不能靠顶层标题转存" }];
  for (const shape of nested) assert.ok(!("kind" in shape));
  const rowsWith = (key: string, value: unknown) => spec.rows.map((row, i) => i === 0 ? { ...row, [key]: value } : row);
  const flat = [
    { ...spec, privateOrigin },
    { ...spec, privateOrigin: null },
    { ...spec, boxMatrixOrigin: privateOrigin },
    { ...spec, rows: rowsWith("targetRowId", "target-a") },
    { ...spec, rows: rowsWith("boxRowId", "target-a") },
    { ...spec, type: wire.type, version: wire.version },
    { ...spec, libraryAppearance: { theme: "aa", paletteMode: "provider", labelPosition: "auto", privateOrigin } },
    { ...oldColumn, boxMatrixOrigin: privateOrigin },
  ];
  for (const [shapes, error] of [[nested, /kind/], [flat, /受保护箱线/]] as const) for (const shape of shapes) {
    const text = JSON.stringify(shape);
    assert.throws(() => readChartDocument(text), error);
    assert.throws(() => normalizeDocument("chart", text), error);
    assert.throws(() => readPortable(portable("protected-new", text)), error);
    for (const [id, version] of [["legacy-box", 1], ["protected-new", 0]] as const) {
      const result = await put(id, text, version);
      assert.equal(result.status, 422);
      const response = await result.json();
      assert.deepEqual(response, { error: "INVALID" });
      assert.deepEqual(snapshot(current), before);
    }
  }
  assert.equal((await app.request(route + "/protected-new", { headers: sampleHeaders })).status, 404);
  current.close();
  store = undefined;

  const reopened = store = new WorkStore(dir, { create: false });
  const cold = createServerApp(build, null, reopened);
  assert.deepEqual(snapshot(reopened), before);
  for (const [id, document] of legacy) {
    const response = await cold.request(route + "/" + id, { headers: sampleHeaders });
    assert.equal(response.status, 200);
    const saved = await response.json();
    assert.equal(saved.version, 1);
    assert.equal(saved.body.document, document);
    assert.equal(readChartDocument(saved.body.document).spec.kind, id === "legacy-column" ? "column" : "box");
    const history = await cold.request(route + "/" + id + "/history", { headers: sampleHeaders });
    assert.equal(history.status, 200);
    assert.deepEqual((await history.json()).versions.map((row: { version: number }) => row.version), [1]);
  }
  assert.equal((await cold.request(route + "/protected-new", { headers: sampleHeaders })).status, 404);
});
