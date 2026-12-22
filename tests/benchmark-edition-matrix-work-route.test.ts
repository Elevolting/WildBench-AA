import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { restore, WorkStore } from "../src/backend/work-library/store";
import { benchmarkEditionSourceUtf8, createBenchmarkEditionMatrixWork, editBenchmarkEditionMatrixWork,
  readBenchmarkEditionMatrixWork, writeBenchmarkEditionMatrixWork,
  type BenchmarkEditionMatrixWork } from "../src/shared/charts/benchmark-edition-matrix-work";
import { benchmarkEditionGalleryTargetInput, benchmarkEditionGalleryTokens, benchmarkEditionMatrixWorkMode }
  from "../src/shared/matrix-benchmark-edition-work";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { itemsRoute, normalizeDocument, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const nativeId = "native-benchmark-editions-utf8", build = { version: "test", buildId: "benchmark-editions-work-core" };
const row = { name: "同名", provider: "合成厂", group: "合成组" };
const measure = { format: "number", scale: "linear", better: "higher", reversed: false };
const chart = {
  kind: "benchmark-editions", title: "合成双版本", description: "作者：两版按原分并排；分母不同。", source: "合成报告", referenceUrl: "#",
  editions: [
    { label: "固定 A", source: "左合成出处", referenceUrl: "https://example.test/pinned-a", protocol: "协议 A · 20 条。" },
    { label: "固定 B", source: "右合成出处", referenceUrl: "https://example.test/pinned-b", protocol: "协议 B · 35 条。" },
  ],
  editionMetrics: [{ label: "原分", unit: "分", maximum: 100, definitions: ["原分定义", "原分定义"] }],
  measures: [{ ...measure, label: "左版单位", unit: "分/20条" }, { ...measure, label: "右版单位", unit: "分/35条" }],
  rows: [{ ...row, values: [0, null] }, { ...row, values: [9, 0] }, { ...row, values: [4, 5], hidden: true }],
};
const raw = "\uFEFF" + JSON.stringify(chart, null, 2);
const ordinary = JSON.stringify({
  kind: "matrix", title: "普通矩阵", description: "合成说明", source: "合成来源", referenceUrl: "#",
  measures: [{ ...measure, label: "普通列" }], rows: [{ ...row, values: [0] }],
});
const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const tokens = (value: BenchmarkEditionMatrixWork) => benchmarkEditionGalleryTokens(sha(benchmarkEditionGalleryTargetInput(value)));
const wire = writeBenchmarkEditionMatrixWork;
type Receipt = { snapshot: Item; replayed: boolean };

test("benchmark edition private work uses the same deterministic identity across legal edited values, not across source selection or version", () => {
  const source = { library: "synthetic", id: nativeId, version: 1, rawSha256: sha(benchmarkEditionSourceUtf8(raw)) };
  const choice = { editionOrdinals: [1, 2], metricOrdinals: [1], rowOrdinals: [1, 2] } as const;
  const initial = createBenchmarkEditionMatrixWork(raw, source, choice);
  const edited = readBenchmarkEditionMatrixWork(editBenchmarkEditionMatrixWork(initial,
    [{ rowId: initial.rows[0].rowId, columnId: initial.pairs[0].columns[0].columnId, value: 15 }]));
  assert.deepEqual(tokens(initial), tokens(edited));
  assert.notDeepEqual(tokens(initial), tokens(createBenchmarkEditionMatrixWork(raw, source, { ...choice, rowOrdinals: [2] })));
  assert.notDeepEqual(tokens(initial), tokens(createBenchmarkEditionMatrixWork(raw, { ...source, version: 2 }, choice)));
});

test("real benchmark routes pin exact active paired editions, keep stable value edits and guard receipts, undo and restored libraries", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-benchmark-editions-work-"));
  let store: WorkStore | undefined = new WorkStore(dir);
  t.after(() => { store?.close(); rmSync(dir, { recursive: true, force: true }); });
  let app = createApi(build, store);
  const library = libraryIdentity(store).id, joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const mode = { ...joined, [intervalMatrixWorkHeader]: benchmarkEditionMatrixWorkMode };
  const url = (id: string, suffix = "") => "http://127.0.0.1" + itemsRoute + (id ? "/" + id : "") + suffix;
  const get = (id: string, headers: Record<string, string> = mode, suffix = "") => app.request(url(id, suffix), { headers });
  const put = (id: string, document: string, baseVersion: number, operationId: string,
    headers: Record<string, string> = mode, kind: Item["body"]["kind"] = "matrix", extraBody: object = {}) => app.request(url(id), {
    method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ body: { id, kind, document, ...extraBody }, baseVersion, operationId }),
  });
  const post = (id: string, suffix: string, body: object, headers: Record<string, string> = mode) => app.request(url(id, suffix), {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const issue = async (response: Response, status: number, code: string) => {
    const result = await response.json() as { error: string; current?: unknown };
    assert.equal(response.status, status, JSON.stringify(result));
    assert.equal(result.error, code);
    assert.equal(result.current ?? undefined, undefined);
  };
  const conflict = (response: Response) => issue(response, 409, "BENCHMARK_EDITION_MATRIX_SOURCE_CONFLICT");
  const source = { library, id: nativeId, version: 1, rawSha256: sha(benchmarkEditionSourceUtf8(raw)) };
  const choice = { editionOrdinals: [1, 2], metricOrdinals: [1], rowOrdinals: [1, 2] } as const;
  const first = createBenchmarkEditionMatrixWork(raw, source, choice), firstText = wire(first);
  const { id, operationId } = tokens(first);
  const submit = () => put(id, firstText, 0, operationId);
  const attempt = (doc: BenchmarkEditionMatrixWork) => put(tokens(doc).id, wire(doc), 0, tokens(doc).operationId);

  assert.equal((await put(nativeId, raw, 0, "benchmark-native-v1", joined, "chart")).status, 200);
  assert.equal(store.get(nativeId)?.body.document, raw);
  await issue(await get(nativeId, mode), 404, "NOT_FOUND");
  await issue(await put(id, firstText, 0, operationId, sampleHeaders), 403, "LIBRARY_REQUIRED");
  await issue(await put(id, firstText, 0, operationId, joined), 403, "PRIVATE_BENCHMARK_EDITION_WORK_REQUIRED");
  await issue(await put(id, ordinary, 0, "benchmark-wrong-kind"), 422, "INVALID");
  await issue(await put(id, ordinary, 0, "bench-reserved-target", joined), 409, "OPERATION_CONFLICT");
  await issue(await put(id, firstText, 0, "not-the-confirmed-creation"), 409, "OPERATION_CONFLICT");
  await conflict(await put(id, firstText, 0, operationId, mode, "matrix", { sidecar: true }));
  await conflict(await attempt(createBenchmarkEditionMatrixWork(raw, { ...source, rawSha256: sha(raw.slice(1)) }, choice)));
  const forgedProtocol = structuredClone(first);
  forgedProtocol.native.spec.editions[1].protocol = "协议 B · 20 条。";
  await conflict(await attempt(forgedProtocol));
  const editedText = editBenchmarkEditionMatrixWork(first, [
    { rowId: first.rows[1].rowId, columnId: first.pairs[0].columns[1].columnId, value: 35 },
  ]);
  await conflict(await put(id, editedText, 0, operationId));
  assert.equal(store.get(id), null);

  const created = await submit();
  assert.equal(created.status, 200);
  const firstSnapshot = { id, version: 1, body: { id, kind: "matrix", document: firstText } };
  assert.deepEqual(await created.json(), { snapshot: firstSnapshot, replayed: false });
  assert.equal(normalizeDocument("matrix", firstText, "private-work"), firstText);
  assert.throws(() => readPortable(JSON.stringify(firstSnapshot)), /不是 WildBench/);
  assert.deepEqual(await (await get(id)).json(), firstSnapshot);
  const summaries = async (headers: Record<string, string>) => (await get("", headers)).json() as Promise<{
    items: { id: string; kind: string; title: string; count: number }[];
  }>;
  assert.equal((await summaries(sampleHeaders)).items.some(item => item.id === id), false);
  const visible = (await summaries(joined)).items.find(item => item.id === id)!;
  assert.deepEqual([visible.kind, visible.title, visible.count], ["matrix", chart.title, 2]);
  for (const value of [nativeId, source.rawSha256, "原分定义", "rowOrdinal", "captured"]) assert.ok(!JSON.stringify(visible).includes(value));

  const receipt = { ...mode, "X-WildBench-Operation": operationId };
  await issue(await get(id, joined), 403, "PRIVATE_BENCHMARK_EDITION_WORK_REQUIRED");
  await issue(await get(id, joined, "/history"), 403, "PRIVATE_BENCHMARK_EDITION_WORK_REQUIRED");
  await issue(await get(id, { ...joined, "X-WildBench-Operation": operationId }, "/receipt"), 403, "PRIVATE_BENCHMARK_EDITION_WORK_REQUIRED");
  assert.deepEqual(await (await get(id, receipt, "/receipt")).json(), { version: 1, acceptedVersion: 1 });
  await issue(await get(id, { ...receipt, "X-WildBench-Receipt-Kind": "chart" }, "/receipt"), 400, "INVALID");
  await issue(await get(id, { ...mode, "X-WildBench-Head-Version": "1" }, "/history/1/compare/1"),
    409, "PRIVATE_BENCHMARK_EDITION_COMPARISON_UNSUPPORTED");
  await issue(await post(id, "/publications", { baseVersion: 1 }), 409, "PRIVATE_BENCHMARK_EDITION_PUBLICATION_UNSUPPORTED");
  for (const suffix of ["/publications", "/publications/1", "/publications/1/reviews"]) {
    await issue(await get(id, mode, suffix), 404, "NOT_FOUND");
  }

  const other = new WorkStore(dir, { create: false });
  const newRaw = JSON.stringify({ ...chart, title: "原活动图改成第二版工作修订" });
  try {
    other.save({ id: nativeId, baseVersion: 1, operationId: "benchmark-native-v2", body: { id: nativeId, kind: "chart", document: newRaw } });
  } finally { other.close(); }
  await conflict(await attempt(createBenchmarkEditionMatrixWork(raw, source, { ...choice, rowOrdinals: [2] })));
  assert.deepEqual(await (await submit()).json(), { snapshot: firstSnapshot, replayed: true });
  assert.deepEqual(store.history(id).map(entry => entry.version), [1]);

  const save = await put(id, editedText, 1, "benchmark-right-cell");
  assert.equal(save.status, 200);
  const edited = (await save.json() as Receipt).snapshot, doc = readBenchmarkEditionMatrixWork(edited.body.document);
  assert.deepEqual(doc.native.spec.rows.map(row => row.values), [[0, null], [9, 35]]);
  assert.deepEqual(doc.native.spec.editions, chart.editions);
  assert.deepEqual(doc.native.spec.editionMetrics, chart.editionMetrics);
  assert.deepEqual(doc.rows, first.rows);
  await conflict(await put(id, wire(forgedProtocol), 2, "benchmark-cannot-change-denominator"));
  const forgedCapture = structuredClone(doc);
  forgedCapture.rows[0].captured[0] = null;
  await conflict(await put(id, wire(forgedCapture), 2, "benchmark-cannot-recapture"));
  await issue(await put(id, firstText, 1, "benchmark-stale"), 409, "VERSION_CONFLICT");
  await issue(await put(id, ordinary, 2, "benchmark-no-unprotect"), 422, "INVALID");
  await issue(await put(id, ordinary, 2, "benchmark-missing-mode", joined), 403, "PRIVATE_BENCHMARK_EDITION_WORK_REQUIRED");
  assert.throws(() => store?.save({ id, baseVersion: 2, operationId: "benchmark-store-no-unprotect",
    body: { id, kind: "matrix", document: ordinary } }, undefined, undefined, library), /不能移除/);
  assert.deepEqual(await (await get(id, { ...mode, "X-WildBench-Operation": "benchmark-right-cell" }, "/receipt")).json(),
    { version: 2, acceptedVersion: 2 });
  const undo = await post(id, "/recover", { baseVersion: 2, targetVersion: 1, operationId: "benchmark-undo-right" });
  assert.equal(undo.status, 200);
  const recovered = (await undo.json() as Receipt).snapshot;
  assert.equal(recovered.version, 3);
  assert.equal(recovered.body.document, firstText);
  assert.equal(store.get(nativeId)?.body.document, newRaw);

  const backup = store.backup();
  const copy = join(dir, "different-library");
  restore(backup, copy);
  const coldCopy = new WorkStore(copy, { create: false });
  try {
    const otherLibrary = libraryIdentity(coldCopy).id;
    assert.notEqual(otherLibrary, library);
    const copiedApi = createApi(build, coldCopy);
    const moved = { ...receipt, "X-WildBench-Library": otherLibrary };
    for (const suffix of ["", "/receipt", "/history"]) {
      await issue(await copiedApi.request(url(id, suffix), { headers: moved }), 403, "PRIVATE_BENCHMARK_EDITION_RESTORE_REQUIRED");
    }
    await issue(await copiedApi.request(url(id, "/metadata"), { headers: moved }), 404, "NOT_FOUND");
    const listing = await (await copiedApi.request(url(""), { headers: moved })).json() as { items: { id: string }[] };
    assert.equal(listing.items.some(row => row.id === id), false);
    assert.throws(() => coldCopy.trash(id, 3, true, otherLibrary));
    assert.throws(() => coldCopy.recover(id, 3, 1, "foreign-benchmark-restore", otherLibrary));
    assert.deepEqual(coldCopy.history(id).map(version => version.version), [3, 2, 1]);
  } finally { coldCopy.close(); }

  store.close();
  store = undefined;
  store = new WorkStore(dir, { create: false });
  app = createApi(build, store);
  assert.deepEqual(await (await get(id)).json(), recovered);
  assert.deepEqual(store.history(id).map(entry => entry.version), [3, 2, 1]);
});
