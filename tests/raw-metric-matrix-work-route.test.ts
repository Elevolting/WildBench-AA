import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { restore, WorkStore } from "../src/backend/work-library/store";
import { editRawMetricMatrixWork, makeRawMetricMatrixWorkDocument, projectPublicRawMetricMatrixWork,
  readRawMetricMatrixWorkDocument, writeRawMetricMatrixWorkDocument, type RawMetricMatrixWorkDocument }
  from "../src/shared/charts/raw-metric-matrix-work";
import { serializeMatrixFile } from "../src/shared/matrix-document";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode } from "../src/shared/matrix-interval-work";
import { rawMetricMatrixTargetInput, rawMetricMatrixTokens, rawMetricMatrixWorkMode } from "../src/shared/matrix-raw-metric-work";
import { itemsRoute, readPortable } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

type Mode = "rank-correlation" | "ternary";
const axis = { format: "number", scale: "linear", better: "higher", reversed: false, unit: "Token" };
const same = { name: "同名", provider: "同厂", group: "源组" };
function fixture(kind: Mode) {
  const component = { ...axis, componentOf: "总 Token" };
  return "\uFEFF" + JSON.stringify({ kind, title: "原作者示例 " + kind, description: "留原作者说明", source: "合成来源", referenceUrl: "#",
    measures: kind === "ternary" ? [{ ...component, label: "甲" }, { ...component, label: "乙" }, { ...component, label: "丙" }] :
      [{ ...axis, label: "甲", better: "lower" }, { ...axis, label: "乙" }, { ...axis, label: "丙", role: "sample-count" }],
    rows: [
      { ...same, values: [0, 0, null] }, { ...same, values: [0, 0, 0] }, { ...same, values: [2, 3, 5] },
      { ...same, values: [1, 1, 1], hidden: true },
    ],
    selection: [2, 1, 0, 3],
  }, null, 2) + "\n";
}
function tokens(document: RawMetricMatrixWorkDocument) {
  return rawMetricMatrixTokens(createHash("sha256").update(rawMetricMatrixTargetInput(document)).digest("hex"));
}
const build = { version: "test", buildId: "m17-raw-metric-private-route" };
function api(store: WorkStore) {
  const app = createApi(build, store);
  const library = libraryIdentity(store).id;
  const joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const mode = { ...joined, [intervalMatrixWorkHeader]: rawMetricMatrixWorkMode };
  const url = (id: string, suffix: string) => "http://localhost" + itemsRoute + (id ? "/" + id : "") + suffix;
  function read(id: string, suffix = "", headers: Record<string, string> = mode) {
    return app.request(url(id, suffix), { headers });
  }
  function write(id: string, suffix: string, body: unknown, headers: Record<string, string> = mode, method = "POST") {
    return app.request(url(id, suffix), { method, headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }
  function put(id: string, operationId: string, baseVersion: number, document: string,
    headers: Record<string, string> = mode, kind: "chart" | "matrix" = "matrix") {
    return write(id, "", { operationId, baseVersion, body: { id, kind, document } }, headers, "PUT");
  }
  return { library, joined, mode, read, write, put };
}
async function reply(res: Response, n: number, error?: string) {
  const value = await res.json();
  assert.equal(res.status, n, JSON.stringify(value).slice(0, 260));
  if (error) assert.equal(value.error, error);
  return value;
}

test("rank and ternary share one scoped real SQLite lifecycle with exact native source, same-name raw edits and cold restore", async t => {
  const folder = mkdtempSync(join(tmpdir(), "m17-private-raw-metric-"));
  const dir = join(folder, "original");
  let store = new WorkStore(dir);
  t.after(() => { store.close(); rmSync(folder, { recursive: true, force: true }); });
  let c = api(store);
  const lib = c.library;
  const completed: { id: string; initial: string; operationId: string }[] = [];

  for (const kind of ["rank-correlation", "ternary"] as const) {
    const sourceId = "original-native-" + kind;
    const raw = fixture(kind);
    await reply(await c.put(sourceId, "seed-" + kind, 0, raw, c.joined, "chart"), 200);
    const origin = { library: lib, id: sourceId, version: 1, raw };
    const doc = await makeRawMetricMatrixWorkDocument(kind, origin, [2, 0, 1]);
    const { id, operationId } = tokens(doc);
    const initial = writeRawMetricMatrixWorkDocument(doc);
    const markers = [sourceId, lib, doc.source.rawSha256, ...doc.draft.rowIds!, ...doc.columnIds, "initialValues", "rawSha256"];
    function noPrivate(value: unknown) { for (const mark of markers) assert.ok(!JSON.stringify(value).includes(mark), mark); }
    await reply(await c.put(id, operationId, 0, initial, c.joined), 403, "PRIVATE_RAW_METRIC_WORK_REQUIRED");
    await reply(await c.put(id, operationId, 0, initial, { ...c.joined, [intervalMatrixWorkHeader]: intervalMatrixWorkMode }),
      403, "PRIVATE_RAW_METRIC_WORK_REQUIRED");
    const fake = structuredClone(doc);
    fake.source.rawSha256 = "0".repeat(64);
    const fakeToken = tokens(fake);
    noPrivate(await reply(await c.put(fakeToken.id, fakeToken.operationId, 0, writeRawMetricMatrixWorkDocument(fake)),
      409, "RAW_METRIC_MATRIX_SOURCE_CONFLICT"));
    assert.equal(store.get(fakeToken.id), null);
    assert.equal(store.get(id), null);

    const created = await reply(await c.put(id, operationId, 0, initial), 200);
    assert.equal(created.snapshot.body.document, initial);
    assert.equal(created.replayed, false);
    const listed = (await reply(await c.read("", "", c.joined), 200)).items;
    const row = listed.find((v: { id: string }) => v.id === id);
    assert.deepEqual([row.title, row.count, row.kind, row.version], ["原作者示例 " + kind, 3, "matrix", 1]);
    noPrivate(row);
    const unjoined = (await reply(await c.read("", "", sampleHeaders), 200)).items;
    assert.equal(unjoined.some((v: { id: string }) => v.id === id), false);
    assert.throws(() => readPortable(JSON.stringify(created.snapshot)), /不是 WildBench 矩阵作品/);
    noPrivate(projectPublicRawMetricMatrixWork(doc));
    for (const route of ["/publications", "/publications/1", "/publications/1/reviews"]) {
      noPrivate(await reply(await c.read(id, route, c.joined), 404));
    }
    noPrivate(await reply(await c.write(id, "/publications", { baseVersion: 1 }), 409, "PRIVATE_RAW_METRIC_PUBLICATION_UNSUPPORTED"));
    const limited = { ...c.joined, "X-WildBench-Operation": operationId, "X-WildBench-Head-Version": "1" };
    for (const route of ["", "/history", "/receipt", "/history/1/compare/1"]) {
      noPrivate(await reply(await c.read(id, route, limited), 403, "PRIVATE_RAW_METRIC_WORK_REQUIRED"));
    }
    noPrivate(await reply(await c.read(id, "/history/1/compare/1", { ...c.mode, "X-WildBench-Head-Version": "1" }),
      409, "PRIVATE_RAW_METRIC_COMPARISON_UNSUPPORTED"));

    const first = doc.rows.find(row => row.sourceIndex === 0)!;
    const second = doc.rows.find(row => row.sourceIndex === 1)!;
    const changed = editRawMetricMatrixWork(initial, [{ rowId: first.rowId, columnId: doc.columnIds[2], value: 0 },
      { rowId: second.rowId, columnId: doc.columnIds[2], value: null }]);
    const bad = structuredClone(doc);
    [bad.rows[0].sourceIndex, bad.rows[1].sourceIndex] = [bad.rows[1].sourceIndex, bad.rows[0].sourceIndex];
    noPrivate(await reply(await c.put(id, "raw-metric-rebind-" + kind, 1, writeRawMetricMatrixWorkDocument(bad)), 409, "RAW_METRIC_MATRIX_SOURCE_CONFLICT"));
    await reply(await c.put(id, "raw-metric-downgrade-" + kind, 1, serializeMatrixFile(doc.draft)), 422, "INVALID");
    const updated = await reply(await c.put(id, "raw-metric-edit-" + kind, 1, changed), 200);
    assert.equal(updated.snapshot.version, 2);
    const edited = readRawMetricMatrixWorkDocument(updated.snapshot.body.document);
    assert.deepEqual(edited.draft.spec.rows.find((_, i) => edited.rows[i].rowId === first.rowId)?.values, [0, 0, 0]);
    assert.deepEqual(edited.draft.spec.rows.find((_, i) => edited.rows[i].rowId === second.rowId)?.values, [0, 0, null]);
    assert.deepEqual(await reply(await c.put(id, "stale-" + kind, 1, changed), 409), { error: "VERSION_CONFLICT" });

    await reply(await c.put(sourceId, "peer-source-" + kind, 1, raw + " ", c.joined, "chart"), 200);
    const stale = await makeRawMetricMatrixWorkDocument(kind, origin, [0]);
    const staleToken = tokens(stale);
    await reply(await c.put(staleToken.id, staleToken.operationId, 0, writeRawMetricMatrixWorkDocument(stale)), 409,
      "RAW_METRIC_MATRIX_SOURCE_CONFLICT");
    assert.equal(store.get(staleToken.id), null);
    const replay = await reply(await c.put(id, operationId, 0, initial), 200);
    assert.equal(replay.replayed, true);
    assert.equal(replay.snapshot.version, 1);
    assert.deepEqual(await reply(await c.read(id, "/receipt", { ...c.mode, "X-WildBench-Operation": operationId }), 200),
      { version: 2, acceptedVersion: 1 });
    const undo = { baseVersion: 2, targetVersion: 1, operationId: "undo-" + kind };
    await reply(await c.write(id, "/recover", undo, c.joined), 403, "PRIVATE_RAW_METRIC_WORK_REQUIRED");
    assert.equal((await reply(await c.write(id, "/recover", undo), 200)).snapshot.body.document, initial);
    assert.equal((await reply(await c.write(id, "/recover", undo), 200)).replayed, true);
    completed.push({ id, initial, operationId });
  }

  store.close();
  store = new WorkStore(dir, { create: false });
  c = api(store);
  assert.equal(c.library, lib);
  for (const item of completed) {
    const cold = await reply(await c.read(item.id), 200);
    assert.equal(cold.version, 3);
    assert.equal(cold.body.document, item.initial);
    assert.deepEqual((await reply(await c.read(item.id, "/history"), 200)).versions.map((v: { version: number }) => v.version), [3, 2, 1]);
  }
  const copy = join(folder, "restored-other-library");
  restore(store.backup(), copy);
  const other = new WorkStore(copy, { create: false });
  try {
    const isolated = api(other);
    assert.notEqual(isolated.library, lib);
    const listing = (await reply(await isolated.read("", "", isolated.joined), 200)).items;
    for (const { id, initial, operationId } of completed) {
      assert.equal(other.get(id)?.body.document, initial);
      assert.equal(listing.some((entry: { id: string }) => entry.id === id), false);
      await reply(await isolated.read(id, "/metadata", isolated.joined), 404);
      await reply(await isolated.read(id), 403, "PRIVATE_RAW_METRIC_RESTORE_REQUIRED");
      await reply(await isolated.read(id, "/receipt", { ...isolated.mode, "X-WildBench-Operation": operationId }),
        403, "PRIVATE_RAW_METRIC_RESTORE_REQUIRED");
      await reply(await isolated.put(id, operationId, 0, initial), 403, "PRIVATE_RAW_METRIC_RESTORE_REQUIRED");
      assert.equal(other.get(id)?.version, 3);
    }
  } finally { other.close(); }
});
