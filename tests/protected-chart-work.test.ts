import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { defaultChartAppearance, readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { readChartWorkDocument } from "../src/shared/charts/chart-work-document";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { createProtectedBoxDocument, readProtectedBoxDocument, serializeProtectedBoxDocument } from "../src/shared/charts/protected-box-document";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { itemsRoute, normalizeDocument, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const sourceId = "private-source-matrix";
const targetId = "private-target-chart";
const build = { version: "test", buildId: "protected-box-work" };

function matrix() {
  const chart = readChartSpec(JSON.stringify({
    kind: "box", title: "同名箱线", description: "原作者说明", source: "合成来源", referenceUrl: "#",
    measure: { label: "甲".repeat(50), unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    whiskerPercentiles: [12.5, 85],
    rows: Array.from({ length: 2 }, () => ({ name: "同名", provider: "同厂", low: -1, q1: 0, median: 4, q3: 6, high: 6 })),
  }));
  const projected = editableChartCopy(chart, undefined, (type, i) => type + "-synthetic-" + i).draft;
  return readMatrixFile(serializeMatrixFile(projected));
}

function protectBoth(library: string, version = 1) {
  return createProtectedBoxDocument(matrix(), { library, id: sourceId, version }, ["row-synthetic-0", "row-synthetic-1"], {
    ...defaultChartAppearance, showRegisteredAxisUnits: true,
  });
}
const stringOf = serializeProtectedBoxDocument;
type Receipt = { snapshot: Item; replayed: boolean };

test("private chart work normalization is opt-in, and the public projection has no private scope", () => {
  const raw = stringOf(protectBoth("private-library-synthetic"));
  const normalized = normalizeDocument("chart", "\uFEFF" + raw, "private-work");
  assert.equal(normalized, raw);
  const work = readChartWorkDocument(normalized);
  assert.equal(work.kind, "protected-box");
  const publicJson = serializeChartDocument(work.visual);
  for (const secret of ["private-library-synthetic", sourceId, "privateOrigin", "sourceRowId", "targetRowId", "row-synthetic-0"]) {
    assert.equal(publicJson.includes(secret), false, secret);
  }
  assert.deepEqual(readChartDocument(publicJson), work.visual);
  assert.equal(readChartWorkDocument(publicJson).kind, "ordinary");
  const portable = (document: string) => JSON.stringify({ id: targetId, version: 1, body: { id: targetId, kind: "chart", document } });
  assert.throws(() => readPortable(portable(raw)), /kind/);
  assert.doesNotThrow(() => readPortable(portable(publicJson)));
  assert.throws(() => normalizeDocument("chart", raw), /kind/);
  assert.throws(() => normalizeDocument("chart", JSON.stringify({
    ...JSON.parse(publicJson), privateOrigin: { library: "private-library-synthetic" },
  }), "private-work"), /私有出处/);
});

test("actual private PUT pins live origin, freezes associations, and safely replays and reopens SQLite", async t => {
  const location = mkdtempSync(join(tmpdir(), "wildbench-protected-chart-"));
  let store = new WorkStore(location);
  t.after(() => { store.close(); rmSync(location, { recursive: true, force: true }); });
  let app = createApi(build, store);
  const library = libraryIdentity(store).id;
  const joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const book = (id: string, action = "") => "http://127.0.0.1" + itemsRoute + "/" + id + action;
  const get = (id: string, headers: Record<string, string> = joined) => app.request(book(id), { headers });
  const send = (id: string, document: string, version: number, operationId: string, headers: Record<string, string> = joined,
    kind: "chart" | "matrix" = "chart") => app.request(book(id), {
    method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ body: { id, kind, document }, baseVersion: version, operationId }),
  });
  const recover = (headers: Record<string, string>) => app.request(book(targetId, "/recover"), {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ baseVersion: 2, targetVersion: 1, operationId: "restore-original" }),
  });
  const conflict = async (response: Response, error = "BOX_CHART_SOURCE_CONFLICT") => {
    assert.equal(response.status, 409);
    assert.equal((await response.json() as { error: string }).error, error);
  };
  const readSource = () => readMatrixFile(store.get(sourceId)?.body.document as string);
  const originalMatrix = serializeMatrixFile(matrix());
  assert.equal((await send(sourceId, originalMatrix, 0, "source-v1", joined, "matrix")).status, 200);
  const initial = protectBoth(library);
  const raw = stringOf(initial);
  const publicRaw = serializeChartDocument(readChartWorkDocument(raw).visual);
  assert.equal((await send(targetId, raw, 0, "create", sampleHeaders)).status, 403);
  await conflict(await send(targetId, raw, 0, "create", { ...joined, "X-WildBench-Library": "other-library" }), "LIBRARY_CHANGED");
  await conflict(await send(targetId, stringOf(protectBoth("other-library")), 0, "create"));
  await conflict(await send(targetId, stringOf(protectBoth(library, 2)), 0, "create"));
  const swapped = structuredClone(initial);
  [swapped.privateOrigin.rows[0].sourceRowId, swapped.privateOrigin.rows[1].sourceRowId] =
    [swapped.privateOrigin.rows[1].sourceRowId, swapped.privateOrigin.rows[0].sourceRowId];
  await conflict(await send(targetId, stringOf(swapped), 0, "create"));
  assert.equal(store.get(targetId), null);
  const first = await send(targetId, raw, 0, "create");
  assert.equal(first.status, 200);
  const receipt = await first.json() as Receipt;
  assert.equal(receipt.snapshot.version, 1);
  assert.equal(receipt.replayed, false);
  assert.equal(receipt.snapshot.body.document, raw);
  assert.equal((await get(targetId, sampleHeaders)).status, 403);
  assert.equal((await send(targetId, publicRaw, 1, "anonymize", sampleHeaders)).status, 403);
  const restoredSource = serializeMatrixFile({ ...readSource(), spec: { ...readSource().spec, title: "来源变成第二版" } });
  assert.equal((await send(sourceId, restoredSource, 1, "source-v2", joined, "matrix")).status, 200);
  await conflict(await send("new-stale-copy", raw, 0, "create-stale"));
  const replay = await send(targetId, raw, 0, "create");
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), { snapshot: receipt.snapshot, replayed: true });
  const otherSelection = createProtectedBoxDocument(matrix(), { library, id: sourceId, version: 1 }, ["row-synthetic-1"],
    initial.document.appearance);
  await conflict(await send(targetId, stringOf(otherSelection), 0, "create"), "OPERATION_CONFLICT");
  assert.equal(store.history(targetId).length, 1);

  const edited = structuredClone(initial);
  edited.document.spec.title = "改标题后保留原来源";
  edited.document.appearance.theme = "dark";
  edited.document.spec.rows.reverse();
  edited.document.spec.rows[0].value.median = 5;
  const second = await send(targetId, stringOf(edited), 1, "edit-v2");
  assert.equal(second.status, 200);
  const body = (await second.json() as Receipt).snapshot.body;
  assert.deepEqual(readProtectedBoxDocument(body.document), edited);
  const nameChanged = structuredClone(edited);
  nameChanged.document.spec.rows[0].value.name = "替代同名行";
  const tailChanged = structuredClone(edited);
  tailChanged.document.spec.whiskerPercentiles = [15, 85];
  for (const bad of [publicRaw, stringOf(swapped), stringOf(nameChanged), stringOf(tailChanged)]) {
    await conflict(await send(targetId, bad, 2, "should-not-write"));
  }
  assert.equal(store.history(targetId).length, 2);
  assert.equal((await recover(sampleHeaders)).status, 403);
  const reverted = await recover(joined);
  assert.equal(reverted.status, 200);
  assert.equal((await reverted.json() as Receipt).snapshot.body.document, raw);

  const legacyId = "old-native-chart";
  assert.equal((await send(legacyId, publicRaw, 0, "create-old")).status, 200);
  await conflict(await send(legacyId, raw, 1, "cannot-retrofit"));
  assert.equal((await get(legacyId, sampleHeaders)).status, 200);
  assert.equal(store.get(legacyId)?.body.document, publicRaw);
  assert.equal(store.get(sourceId)?.body.document, restoredSource);
  store.close();
  store = new WorkStore(location, { create: false });
  app = createApi(build, store);
  const reopened = await get(targetId);
  assert.equal(reopened.status, 200);
  const opened = await reopened.json() as Item;
  assert.equal(opened.version, 3);
  assert.equal(normalizeDocument("chart", opened.body.document, "private-work"), raw);
  assert.deepEqual(readProtectedBoxDocument(opened.body.document), initial);
});
