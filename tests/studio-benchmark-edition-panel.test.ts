import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { applyBenchmarkEditionInputs, benchmarkEditionPairEditor, BenchmarkEditionInputError }
  from "../src/app/builder/studio/_matrix/studio-benchmark-edition-panel-model";
import { benchmarkEditionEditOperation, prepareStudioBenchmarkEditionSave, readStudioBenchmarkEditionItem }
  from "../src/app/builder/studio/_matrix/studio-benchmark-edition-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { benchmarkEditionSourceUtf8, createBenchmarkEditionMatrixWork, exportUnlinkedBenchmarkEditionChart,
  readBenchmarkEditionMatrixWork, writeBenchmarkEditionMatrixWork } from "../src/shared/charts/benchmark-edition-matrix-work";
import { apiPrefix } from "../src/shared/import-api";
import { benchmarkEditionGalleryTargetInput, benchmarkEditionGalleryTokens, benchmarkEditionMatrixWorkMode }
  from "../src/shared/matrix-benchmark-edition-work";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";

const nativeId = "private-edition-panel-native", sample = { name: "合成同名", provider: "合成厂", group: "合成组" };
const axis = { format: "number", scale: "linear", better: "higher", reversed: false };
const native = {
  kind: "benchmark-editions", title: "双版原分", description: "作者原文保持", source: "合成", referenceUrl: "#",
  editions: [{ label: "固定左版", source: "左源", protocol: "合成左册20条", referenceUrl: "https://example.test/fixed-a" },
    { label: "固定右版", source: "右源", protocol: "合成右册35条", referenceUrl: "https://example.test/fixed-b" }],
  editionMetrics: [
    { label: "第一整对", unit: "分", maximum: 100, definitions: ["同定义", "同定义"] },
    { label: "第二整对", unit: "分", maximum: 10, definitions: ["另左", "另右"] },
  ],
  measures: [{ ...axis, label: "左1" }, { ...axis, label: "右1" }, { ...axis, label: "左2" }, { ...axis, label: "右2" }],
  rows: [{ ...sample, values: [0, null, 3, 4] }, { ...sample, values: [9, 0, 5, null] }],
};
const raw = "\uFEFF" + JSON.stringify(native, null, 2);
const sha = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function sampleWork(library = "synthetic-benchmark-editions-ui") {
  return createBenchmarkEditionMatrixWork(raw, { id: nativeId, version: 1, rawSha256: sha(benchmarkEditionSourceUtf8(raw)), library },
    { editionOrdinals: [1, 2], metricOrdinals: [1, 2], rowOrdinals: [2, 1] });
}

test("row/metric editor binds the two editions and stages precise changes across same-name rows without a numeric blank becoming 0", () => {
  const work = sampleWork(), a = benchmarkEditionPairEditor(work, 1, 2), b = benchmarkEditionPairEditor(work, 2, 1);
  assert.notEqual(a.rowId, b.rowId);
  assert.deepEqual(b.cells.map(cell => [cell.editionOrdinal, cell.edition.label, cell.current]), [[1, "固定左版", 9], [2, "固定右版", 0]]);
  const edits = [{ rowId: a.rowId, columnId: a.cells[1].columnId, input: { state: "missing" } },
    { rowId: b.rowId, columnId: b.cells[1].columnId, input: { state: "value", text: "３５" } }] as const;
  const changed = readBenchmarkEditionMatrixWork(applyBenchmarkEditionInputs(work, edits));
  assert.deepEqual(changed.native.spec.rows.map(row => row.values), [[0, null, 3, null], [9, 35, 5, null]]);
  assert.deepEqual(changed.rows, work.rows);
  for (const invalid of ["", "-0", "1e-500", "101"]) assert.throws(() => applyBenchmarkEditionInputs(work, [
    { rowId: b.rowId, columnId: b.cells[1].columnId, input: { state: "value", text: invalid } },
  ]), (error: unknown) => error instanceof BenchmarkEditionInputError && error.rowOrdinal === 2 && error.metricOrdinal === 1);
  const unlinked = exportUnlinkedBenchmarkEditionChart(changed), publicChart = readChartDocument(unlinked);
  assert.equal(publicChart.spec.kind, "benchmark-editions");
  assert.deepEqual(publicChart.spec, changed.native.spec);
  for (const privateToken of [nativeId, work.source.library, work.source.rawSha256, a.rowId, b.cells[1].columnId]) {
    assert.ok(!unlinked.includes(privateToken));
  }
});

test("panel edit, same-value zero writes and undo use the actual dedicated work endpoint", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-benchmark-editions-panel-"));
  const store = new WorkStore(dir);
  const app = createApi({ version: "test", buildId: "benchmark-editions-panel" }, store);
  const library = libraryIdentity(store).id, work = sampleWork(library), wire = writeBenchmarkEditionMatrixWork(work);
  store.save({ id: nativeId, body: { id: nativeId, kind: "chart", document: raw }, baseVersion: 0, operationId: "panel-benchmark-native" });
  const { id, operationId } = benchmarkEditionGalleryTokens(sha(benchmarkEditionGalleryTargetInput(work)));
  store.save({ id, baseVersion: 0, operationId, body: { id, kind: "matrix", document: wire } }, undefined, undefined, library);
  bindLibrary(library);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const packets: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    url.pathname = url.pathname.slice(apiPrefix.length);
    if (init?.method === "PUT") {
      assert.equal(new Headers(init.headers).get(intervalMatrixWorkHeader), benchmarkEditionMatrixWorkMode);
      const data = JSON.parse(String(init.body));
      packets.push(data.operationId);
    }
    return app.request(url, init);
  };
  const initial = await readStudioBenchmarkEditionItem(library, id);
  const b = benchmarkEditionPairEditor(work, 2, 1);
  const noop = applyBenchmarkEditionInputs(work, [{ rowId: b.rowId, columnId: b.cells[1].columnId, input: { state: "value", text: "0.0" } }]);
  assert.equal(noop, wire);
  assert.deepEqual(await prepareStudioBenchmarkEditionSave(library, initial, noop, "benchmark-panel-noop").commit(), initial);
  assert.deepEqual(packets, []);
  const editing = applyBenchmarkEditionInputs(work, [{ rowId: b.rowId, columnId: b.cells[1].columnId, input: { state: "value", text: "35" } }]);
  const editId = await benchmarkEditionEditOperation(library, initial, editing);
  const updated = await prepareStudioBenchmarkEditionSave(library, initial, editing, editId).commit();
  assert.equal(updated.version, 2);
  assert.deepEqual(readBenchmarkEditionMatrixWork(updated.body.document).native.spec.rows.map(row => row.values), [[0, null, 3, 4], [9, 35, 5, null]]);
  const undoId = await benchmarkEditionEditOperation(library, updated, wire);
  const restored = await prepareStudioBenchmarkEditionSave(library, updated, wire, undoId).commit();
  assert.equal(restored.version, 3);
  assert.equal(restored.body.document, wire);
  assert.deepEqual(packets, [editId, undoId]);
  assert.equal((await readStudioBenchmarkEditionItem(library, id)).body.document, wire);
  assert.equal(store.get(nativeId)?.body.document, raw);
});
