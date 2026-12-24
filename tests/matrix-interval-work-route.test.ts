import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createServerApp } from "../src/backend/server";
import { WorkStore, type DatabaseSync } from "../src/backend/work-library/store";
import { apiPrefix } from "../src/shared/import-api";
import { defaultMatrixAppearance, readIntervalMatrixCodec, readMatrixFile, serializeIntervalMatrixCodec,
  serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { itemsRoute, readPortable } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";
import { libraryIdentity } from "../src/backend/work-library/identity";

test("ordinary item writes reject protected interval v3 without changing existing v1/v2 history", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-interval-route-"));
  const build = { version: "test", buildId: "m17-interval-route" };
  let store: WorkStore | undefined;
  t.after(() => { store?.close(); rmSync(dir, { recursive: true, force: true }); });
  const original = store = new WorkStore(dir);
  const app = createServerApp(build, null, original);
  const route = apiPrefix + itemsRoute;
  const sourceMeasure = { label: "原时延", unit: "ms", format: "number", scale: "linear",
    better: "lower", reversed: false } as const;
  const draft: MatrixDraft = {
    presetId: "custom-saved", rowIds: ["row-a"], columnIds: ["low", "value", "high", "samples"],
    weights: [0, 0, 0, 0], sortByWeighted: false, completeOnly: false, appearance: defaultMatrixAppearance,
    presentation: defaultMatrixPresentation("table"), artwork: { logos: [], entries: [] },
    spec: { kind: "matrix", title: "区间 API 合成用例", source: "合成出处", description: "作者原话", referenceUrl: "#",
      measures: [{ ...sourceMeasure, label: "下界", role: "uncertainty" }, sourceMeasure,
        { ...sourceMeasure, label: "上界", role: "uncertainty" },
        { label: "样本数", role: "sample-count", format: "number", scale: "linear", better: "higher", reversed: false }],
      rows: [{ name: "同名", provider: "合成", group: "原组", values: [-2, 0, 3, 0] }] },
  };
  const v3 = serializeIntervalMatrixCodec({
    draft, intervalTransfer: { sourceMeasure, columnIds: { low: "low", value: "value", high: "high", samples: "samples" },
      rankRanges: [{ rowId: "row-a", text: "2–4（并列）" }] },
  }, true);
  assert.equal(readIntervalMatrixCodec(v3).draft.spec.rows[0].values[3], 0);
  const legacy = [["legacy-v1", serializeMatrixFile(draft)], ["legacy-v2", serializeMatrixFile({ ...draft,
    publicMeasurements: [{ rowId: "row-a", columnId: "value", dataset: "合成资料", datasetVersion: "v1",
      sourceUrl: "https://example.org/datasets/v1", handEdited: false }],
  })]] as const;
  assert.deepEqual(legacy.map(([, document]) => JSON.parse(document).version), [1, 2]);
  const item = (id: string, document: string) => ({ id, kind: "matrix" as const, document });
  let operation = 0;
  const put = (id: string, document: string, baseVersion: number, joined = false) => app.request(route + "/" + id, {
    method: "PUT", headers: { ...sampleHeaders, ...(joined ? { "X-WildBench-Library": libraryIdentity(original).id } : {}), "Content-Type": "application/json" },
    body: JSON.stringify({ body: item(id, document), baseVersion, operationId: "interval-route-" + ++operation }),
  });
  for (const [id, document] of legacy) {
    const response = await put(id, document, 0);
    assert.equal(response.status, 200);
    const receipt = await response.json();
    assert.equal(receipt.snapshot.version, 1);
    assert.equal(receipt.replayed, false);
  }
  const sqlite = process.getBuiltinModule("node:sqlite") as {
    DatabaseSync: new (path: string, options: { readOnly: boolean }) => DatabaseSync;
  };
  const snapshot = (db: WorkStore) => {
    const sql = new sqlite.DatabaseSync(join(dir, "workspace.sqlite"), { readOnly: true });
    try {
      return {
        directory: db.directory(), items: legacy.map(([id]) => db.get(id)),
        revisions: sql.prepare("SELECT * FROM revisions ORDER BY id, version").all(),
        catalog: sql.prepare("SELECT * FROM work_catalog ORDER BY id").all(),
        metadata: sql.prepare("SELECT * FROM work_metadata ORDER BY id").all(),
      };
    } finally { sql.close(); }
  };
  const before = snapshot(original);
  const wire = JSON.parse(v3);
  const { type: omittedType, ...noType } = wire;
  void omittedType;
  for (const [id, document, baseVersion] of [
    ["legacy-v1", v3, 1], ["legacy-v1", JSON.stringify(noType), 1],
    ["legacy-v1", JSON.stringify({ ...wire, version: 1 }), 1],
    ["legacy-v2", JSON.stringify({ ...wire, version: 2 }), 1],
    ["new-interval", v3, 0],
  ] as const) {
    const response = await put(id, document, baseVersion);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "LIBRARY_REQUIRED" });
    const joined = await put(id, document, baseVersion, true);
    assert.equal(joined.status, 403);
    assert.deepEqual(await joined.json(), { error: "PRIVATE_INTERVAL_WORK_REQUIRED" });
    assert.deepEqual(snapshot(original), before);
  }
  assert.throws(() => readPortable(JSON.stringify({ id: "new-interval", version: 1, body: item("new-interval", v3) })), /不支持区间矩阵/);
  assert.equal((await app.request(route + "/new-interval", { headers: sampleHeaders })).status, 404);

  original.close();
  store = undefined;
  const reopened = store = new WorkStore(dir, { create: false });
  const resumed = createServerApp(build, null, reopened);
  assert.deepEqual(snapshot(reopened), before);
  assert.equal((await resumed.request(route + "/new-interval", { headers: sampleHeaders })).status, 404);
  for (const [id, document] of legacy) {
    const response = await resumed.request(route + "/" + id, { headers: sampleHeaders });
    assert.equal(response.status, 200);
    const saved = await response.json();
    assert.equal(saved.version, 1);
    assert.equal(saved.body.document, document);
    const canonical = serializeMatrixFile(readMatrixFile(document));
    assert.deepEqual(JSON.parse(canonical), JSON.parse(document));
    assert.equal(serializeMatrixFile(readMatrixFile(saved.body.document)), canonical);
    const history = await resumed.request(route + "/" + id + "/history", { headers: sampleHeaders });
    assert.equal(history.status, 200);
    assert.deepEqual((await history.json()).versions.map((v: { version: number }) => v.version), [1]);
  }
});
