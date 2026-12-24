import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { projectWorkPortableEntry } from "../src/app/builder/studio/work-portable-export";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { restore, WorkStore } from "../src/backend/work-library/store";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { intervalChartWorkHeader, intervalChartWorkMode, linkedChartWorkMode, protectedLinkedChartTargetInput,
  protectedLinkedChartTokens, readChartWorkDocument } from "../src/shared/charts/chart-work-document";
import { createProtectedLinkedDocument, projectPublicLinkedDocument, readProtectedLinkedDocument,
  serializeProtectedLinkedDocument, type ProtectedLinkedDocument } from "../src/shared/charts/protected-linked-document";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { linkedGalleryTargetInput, linkedGalleryTokens, linkedMatrixWorkMode, makeLinkedMatrixWorkDocument,
  writeLinkedMatrixWorkDocument } from "../src/shared/matrix-linked-work";
import { itemsRoute, normalizeDocument, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const originId = "private-original-linked-chart";
const sample = { name: "同名", provider: "合成厂" };
const raw = "\uFEFF" + JSON.stringify({
  kind: "linked", title: "原作者完整标题", description: "原作者说明，保留原字", source: "合成原出处", referenceUrl: "#",
  x: { label: "原时延", unit: "ms", format: "number", better: "lower", scale: "linear", reversed: true },
  y: { label: "原质量", unit: "分", format: "number", better: "higher", scale: "linear", reversed: false },
  points: [
    { ...sample, series: "明示", x: 3, y: 0, order: 0, samples: 0 },
    { ...sample, series: "隐式", x: 9, y: 0 },
    { ...sample, series: "明示", x: 3, y: 0, order: -2 },
    { ...sample, series: "隐式", x: 1, y: 0, samples: 0 },
  ],
}) + "\n";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
function chartTokens(doc: ProtectedLinkedDocument) { return protectedLinkedChartTokens(sha(protectedLinkedChartTargetInput(doc))); }

function api(store: WorkStore) {
  const app = createApi({ version: "test", buildId: "m17-protected-linked-chart-route" }, store);
  const library = libraryIdentity(store).id;
  const joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const chart = { ...joined, [intervalChartWorkHeader]: linkedChartWorkMode };
  const matrix = { ...joined, [intervalMatrixWorkHeader]: linkedMatrixWorkMode };
  const url = (id: string, suffix: string) => "http://localhost" + itemsRoute + (id ? "/" + id : "") + suffix;
  function get(id: string, suffix = "", headers: Record<string, string> = chart) {
    return app.request(url(id, suffix), { headers });
  }
  function write(id: string, suffix: string, data: unknown, headers: Record<string, string> = chart, method = "POST") {
    return app.request(url(id, suffix), { method, headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(data) });
  }
  function save(id: string, op: string, baseVersion: number, document: string, headers: Record<string, string> = chart,
    kind: "matrix" | "chart" = "chart") {
    return write(id, "", { baseVersion, operationId: op, body: { id, kind, document } }, headers, "PUT");
  }
  return { library, joined, chart, matrix, get, write, save };
}

async function response(r: Response, code: number, error?: string) {
  const value = await r.json();
  assert.equal(r.status, code, JSON.stringify(value).slice(0, 250));
  if (error) assert.equal(value.error, error);
  return value;
}

test("real native linked chart route protects both lineages; stale source, exact retries, restore, cold read and ordinary projection", async t => {
  const root = mkdtempSync(join(tmpdir(), "m17-protected-linked-chart-"));
  const dir = join(root, "author-library");
  let store = new WorkStore(dir);
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
  let c = api(store);
  const lib = c.library;
  const baseChart = await response(await c.save(originId, "linked-native-seed", 0, raw, c.joined), 200);
  assert.equal(baseChart.snapshot.body.document, raw);
  assert.equal((await response(await c.get(originId, "", sampleHeaders), 200)).body.document, raw);
  const matrix = await makeLinkedMatrixWorkDocument({ library: lib, id: originId, version: 1, raw }, [0, 1, 2, 3]);
  const matrixToken = linkedGalleryTokens(sha(linkedGalleryTargetInput(matrix)));
  const matrixRaw = writeLinkedMatrixWorkDocument(matrix);
  await response(await c.save(matrixToken.id, matrixToken.operationId, 0, matrixRaw, c.matrix, "matrix"), 200);
  const matrixHead = { library: lib, id: matrixToken.id, version: 1, raw: matrixRaw };

  const proof = await createProtectedLinkedDocument(matrixHead, matrix.draft.rowIds!);
  const { id, operationId } = chartTokens(proof);
  const initial = serializeProtectedLinkedDocument(proof);
  const canaries = [lib, originId, matrixToken.id, proof.privateOrigin.source.rawSha256, proof.privateOrigin.nativeSource.rawSha256,
    "privateOrigin", "sourceRowId", "sourceObservation", "targetPointId", ...matrix.draft.rowIds!, ...matrix.draft.columnIds!,
    ...proof.privateOrigin.rows.map(r => r.targetPointId)];
  function noPrivate(value: unknown) {
    for (const needle of canaries) assert.ok(!JSON.stringify(value).includes(needle), needle);
  }
  assert.equal(normalizeDocument("chart", initial, "private-work"), initial);
  await response(await c.save(id, operationId, 0, initial, c.joined), 403, "PRIVATE_LINKED_CHART_REQUIRED");
  await response(await c.save(id, operationId, 0, initial, sampleHeaders), 403, "LIBRARY_REQUIRED");
  await response(await c.save(id, operationId, 0, initial, { ...c.joined, [intervalChartWorkHeader]: intervalChartWorkMode }),
    403, "PRIVATE_LINKED_CHART_REQUIRED");
  await response(await c.save(id + "-another", operationId, 0, initial), 409, "LINKED_CHART_SOURCE_CONFLICT");

  const checksumLie = structuredClone(proof);
  checksumLie.privateOrigin.source.rawSha256 = "0".repeat(64);
  const tokenLie = chartTokens(checksumLie);
  noPrivate(await response(await c.save(tokenLie.id, tokenLie.operationId, 0, serializeProtectedLinkedDocument(checksumLie)),
    409, "LINKED_CHART_SOURCE_CONFLICT"));
  assert.equal(store.get(tokenLie.id), null);
  const fakeLineage = structuredClone(proof);
  fakeLineage.privateOrigin.nativeSource.version++;
  await response(await c.save(id, operationId, 0, serializeProtectedLinkedDocument(fakeLineage)), 409, "LINKED_CHART_SOURCE_CONFLICT");
  const partial = structuredClone(proof);
  const omitted = partial.privateOrigin.rows.pop()!;
  partial.document.points = partial.document.points.filter(p => p.targetPointId !== omitted.targetPointId);
  const partialToken = chartTokens(partial);
  await response(await c.save(partialToken.id, partialToken.operationId, 0, serializeProtectedLinkedDocument(partial)),
    409, "LINKED_CHART_SOURCE_CONFLICT");
  assert.equal(store.get(partialToken.id), null);
  const initialTampered = structuredClone(proof);
  initialTampered.document.points[0].x = 5;
  await response(await c.save(id, operationId, 0, serializeProtectedLinkedDocument(initialTampered)), 409, "LINKED_CHART_SOURCE_CONFLICT");
  assert.equal(store.get(id), null);

  const committed = await response(await c.save(id, operationId, 0, initial), 200);
  assert.equal(committed.replayed, false);
  assert.equal(committed.snapshot.body.document, initial);
  const ordinaryDirectory = (await response(await c.get("", "", sampleHeaders), 200)).items;
  assert.equal(ordinaryDirectory.some((row: { id: string }) => row.id === id), false);
  const joinedDirectory = (await response(await c.get("", "", c.joined), 200)).items;
  const summary = joinedDirectory.find((row: { id: string }) => row.id === id);
  assert.deepEqual([summary.title, summary.count, summary.kind, summary.version], ["原作者完整标题", 4, "chart", 1]);
  noPrivate(summary);
  noPrivate(await response(await c.get(id, "/metadata", c.joined), 200));

  const proofHeaders = { ...c.chart, "X-WildBench-Operation": operationId, "X-WildBench-Receipt-Kind": "chart" };
  for (const suffix of ["", "/history", "/receipt"]) {
    const bare = { ...c.joined, "X-WildBench-Operation": operationId, "X-WildBench-Receipt-Kind": "chart" };
    noPrivate(await response(await c.get(id, suffix, bare), 403, "PRIVATE_LINKED_CHART_REQUIRED"));
  }
  assert.deepEqual(await response(await c.get(id, "/receipt", proofHeaders), 200), { version: 1, acceptedVersion: 1 });
  for (const suffix of ["/publications", "/publications/1", "/publications/1/reviews"]) {
    noPrivate(await response(await c.get(id, suffix), 404));
  }
  noPrivate(await response(await c.write(id, "/publications", { baseVersion: 1 }), 404));
  assert.throws(() => readPortable(JSON.stringify(committed.snapshot)), /kind/);
  const projected = projectWorkPortableEntry(committed.snapshot);
  assert.equal(projected.visualOnly, true);
  noPrivate(projected.entry);
  const portable = readPortable(JSON.stringify(projected.entry)) as Item;
  assert.deepEqual(readChartDocument(portable.body.document).spec, projectPublicLinkedDocument(proof));
  assert.equal(readChartDocument(portable.body.document).appearance.showRegisteredAxisUnits, true);
  assert.equal(readChartWorkDocument(initial).kind, "protected-linked");

  // Same library with special mode may edit only stable X/Y, never rebind, replace with
  // ordinary, or promote an existing ordinary ID to a protected chart.
  const rebound = structuredClone(proof);
  [rebound.privateOrigin.rows[0].targetPointId, rebound.privateOrigin.rows[2].targetPointId] =
    [rebound.privateOrigin.rows[2].targetPointId, rebound.privateOrigin.rows[0].targetPointId];
  await response(await c.save(id, "linked-fake-rebind", 1, serializeProtectedLinkedDocument(rebound)), 409, "LINKED_CHART_SOURCE_CONFLICT");
  const samples = structuredClone(proof);
  samples.privateOrigin.rows[0].samples = null;
  await response(await c.save(id, "linked-fake-samples", 1, serializeProtectedLinkedDocument(samples)), 409, "LINKED_CHART_SOURCE_CONFLICT");
  await response(await c.save(id, "linked-downgrade", 1, portable.body.document), 409, "LINKED_CHART_SOURCE_CONFLICT");
  await response(await c.save(originId, "linked-upgrade", 1, initial), 409, "LINKED_CHART_SOURCE_CONFLICT");
  const edited = structuredClone(proof);
  edited.document.points[2].x = 4;
  edited.document.points.reverse();
  edited.privateOrigin.rows.reverse();
  const editedRaw = serializeProtectedLinkedDocument(edited);
  const updated = await response(await c.save(id, "linked-native-x-edit", 1, editedRaw), 200);
  assert.equal(updated.snapshot.version, 2);
  assert.deepEqual(projectPublicLinkedDocument(readProtectedLinkedDocument(updated.snapshot.body.document)).points
    .map(p => [p.x, p.y, p.samples, p.order]), [[3, 0, 0, 0], [9, 0, undefined, undefined], [4, 0, undefined, -2], [1, 0, 0, undefined]]);
  assert.deepEqual(await response(await c.save(id, "linked-stale-edit", 1, editedRaw), 409), { error: "VERSION_CONFLICT" });
  assert.deepEqual(await response(await c.save(id, "linked-native-x-edit", 1, initial), 409), { error: "OPERATION_CONFLICT" });

  const nextMatrix = structuredClone(matrix);
  nextMatrix.draft.spec.rows[0].values[0] = 7;
  await response(await c.save(matrixToken.id, "linked-matrix-source-moved", 1, writeLinkedMatrixWorkDocument(nextMatrix), c.matrix, "matrix"), 200);
  const stale = await createProtectedLinkedDocument(matrixHead, [matrix.draft.rowIds![0], matrix.draft.rowIds![2]]);
  const staleToken = chartTokens(stale);
  await response(await c.save(staleToken.id, staleToken.operationId, 0, serializeProtectedLinkedDocument(stale)), 409,
    "LINKED_CHART_SOURCE_CONFLICT");
  assert.equal(store.get(staleToken.id), null);
  const replay = await response(await c.save(id, operationId, 0, initial), 200);
  assert.equal(replay.replayed, true);
  assert.equal(replay.snapshot.version, 1);
  assert.deepEqual(await response(await c.get(id, "/receipt", proofHeaders), 200), { version: 2, acceptedVersion: 1 });

  const restoreIntent = { baseVersion: 2, targetVersion: 1, operationId: "linked-native-undo" };
  await response(await c.write(id, "/recover", restoreIntent, c.joined), 403, "PRIVATE_LINKED_CHART_REQUIRED");
  assert.equal((await response(await c.write(id, "/recover", restoreIntent), 200)).snapshot.body.document, initial);
  assert.equal((await response(await c.write(id, "/recover", restoreIntent), 200)).replayed, true);
  store.close();
  store = new WorkStore(dir, { create: false });
  c = api(store);
  assert.equal(c.library, lib);
  const cold = await response(await c.get(id), 200);
  assert.equal(cold.version, 3);
  assert.equal(cold.body.document, initial);
  const history = await response(await c.get(id, "/history"), 200);
  noPrivate(history);
  assert.deepEqual(history.versions.map((entry: { version: number }) => entry.version), [3, 2, 1]);
  assert.equal(store.get(originId)?.body.document, raw);

  const copy = join(root, "restored-without-lineage-map");
  restore(store.backup(), copy);
  const other = new WorkStore(copy, { create: false });
  try {
    const isolated = api(other);
    assert.notEqual(isolated.library, lib);
    assert.equal(other.get(id)?.body.document, initial);
    const crossList = (await response(await isolated.get("", "", isolated.joined), 200)).items;
    assert.equal(crossList.some((row: { id: string }) => row.id === id), false);
    await response(await isolated.get(id, "/metadata", isolated.joined), 404);
    for (const suffix of ["", "/history", "/receipt"]) {
      const h = { ...isolated.chart, "X-WildBench-Operation": operationId, "X-WildBench-Receipt-Kind": "chart" };
      noPrivate(await response(await isolated.get(id, suffix, h), 403, "PRIVATE_LINKED_CHART_RESTORE_REQUIRED"));
    }
    await response(await isolated.get(id, "", c.chart), 409, "LIBRARY_CHANGED");
    await response(await isolated.save(id, operationId, 0, initial), 403, "PRIVATE_LINKED_CHART_RESTORE_REQUIRED");
    await response(await isolated.write(id, "/recover", restoreIntent), 403, "PRIVATE_LINKED_CHART_RESTORE_REQUIRED");
    await response(await isolated.write(id, "/trash", { baseVersion: 3, trashed: true }), 403, "PRIVATE_LINKED_CHART_RESTORE_REQUIRED");
    assert.equal(other.get(id)?.version, 3);
  } finally { other.close(); }
});
