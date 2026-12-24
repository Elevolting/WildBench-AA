import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { projectWorkPortableEntry } from "../src/app/builder/studio/work-portable-export";
import { defaultChartAppearance, readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { intervalChartWorkHeader, intervalChartWorkMode, readChartWorkDocument } from "../src/shared/charts/chart-work-document";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { createProtectedIntervalDocument, readProtectedIntervalDocument, serializeProtectedIntervalDocument } from "../src/shared/charts/protected-interval-document";
import { serializeMatrixFile } from "../src/shared/matrix-document";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode, writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";
import { itemsRoute, normalizeDocument, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const sourceId = "private-v3-source";
const targetId = "native-protected-interval";
const ids = ["row-source-only-0", "row-source-only-1"];
const native = readChartSpec(JSON.stringify({
  kind: "interval", title: "合成同名区间", description: "作者原话", source: "合成资料", referenceUrl: "#",
  measure: { label: "甲".repeat(60), unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
  rows: [
    { name: "同名", provider: "同厂", low: -2, value: 0, high: 8, samples: 0, rankRange: "并列 2–4" },
    { name: "同名", provider: "同厂", low: -2, value: 2, high: 8, samples: null, rankRange: "第5-7（开放）" },
  ],
}));
if (native.kind !== "interval") throw new Error("fixture");
const { payload } = planEditableIntervalMatrixCopy(native, undefined, (type, i) => type + "-source-only-" + i);
const originalMatrix = writeIntervalMatrixWorkDocument(payload);

function copy(library: string, id = sourceId, version = 1, selected = ids) {
  return createProtectedIntervalDocument({ ...payload.draft, intervalTransfer: payload.intervalTransfer },
    { library, id, version }, selected, { ...defaultChartAppearance, showRegisteredAxisUnits: true });
}
const wire = serializeProtectedIntervalDocument;
type Receipt = { snapshot: Item; replayed: boolean };

test("protected native interval chart is private by default; portable visual retains ranks but excludes private scope", () => {
  const library = "private-library-synthetic";
  const wrapper = copy(library);
  const raw = wire(wrapper);
  assert.equal(normalizeDocument("chart", "\uFEFF" + raw, "private-work"), raw);
  const doc = readChartWorkDocument(raw);
  assert.equal(doc.kind, "protected-interval");
  const snapshot: Item = { id: targetId, version: 1, body: { id: targetId, kind: "chart", document: raw } };
  assert.throws(() => readPortable(JSON.stringify(snapshot)), /kind/);
  assert.throws(() => normalizeDocument("chart", raw), /kind/);
  const download = projectWorkPortableEntry(snapshot);
  assert.equal(download.visualOnly, true);
  const text = JSON.stringify(download.entry);
  for (const token of [library, sourceId, ...ids, "privateOrigin", "sourceColumns", "targetRowId", "interval-row-1"]) {
    assert.equal(text.includes(token), false, token);
  }
  const ordinary = readPortable(text) as Item;
  assert.deepEqual(readChartDocument(ordinary.body.document), doc.visual);
  const { spec } = doc.visual;
  assert.equal(spec.kind, "interval");
  if (spec.kind !== "interval") throw new Error("fixture");
  assert.deepEqual(spec.rows.map(row => [row.value, row.samples, row.rankRange]), [[0, 0, "并列 2–4"], [2, null, "第5-7（开放）"]]);
  assert.equal(spec.measure.unit, "ms");
});

test("real private interval chart route authenticates live v3 source, freezes origins, and restores SQLite history", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-native-interval-chart-"));
  let store: WorkStore | undefined = new WorkStore(dir);
  t.after(() => { store?.close(); rmSync(dir, { recursive: true, force: true }); });
  const build = { version: "test", buildId: "native-interval-chart-work" };
  let app = createApi(build, store);
  const library = libraryIdentity(store).id;
  const joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const joinedChart = { ...joined, [intervalChartWorkHeader]: intervalChartWorkMode };
  const joinedMatrix = { ...joined, [intervalMatrixWorkHeader]: intervalMatrixWorkMode };
  const book = (id: string, action = "") => "http://127.0.0.1" + itemsRoute + "/" + id + action;
  const get = (id: string, headers: Record<string, string> = joinedChart, suffix = "") => app.request(book(id, suffix), { headers });
  const send = (id: string, document: string, version: number, operationId: string,
    headers: Record<string, string> = joinedChart, kind: Item["body"]["kind"] = "chart",
    extra: Record<string, string> = {}) => app.request(book(id), {
    method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ body: { id, kind, document, ...extra }, baseVersion: version, operationId }),
  });
  const recover = (headers: Record<string, string> = joinedChart) => app.request(book(targetId, "/recover"), {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ baseVersion: 2, targetVersion: 1, operationId: "restore-original-interval" }),
  });
  const issue = async (response: Response, status: number, error: string) => {
    const result = await response.json() as { error: string; current?: unknown };
    assert.equal(response.status, status, JSON.stringify(result));
    assert.equal(result.error, error);
    assert.equal(result.current, undefined);
  };
  const conflict = (response: Response) => issue(response, 409, "INTERVAL_CHART_SOURCE_CONFLICT");

  assert.equal((await send(sourceId, originalMatrix, 0, "source-v1", joinedMatrix, "matrix")).status, 200);
  const olderId = "ordinary-v1-matrix";
  assert.equal((await send(olderId, serializeMatrixFile(payload.draft), 0, "unprotected-matrix", joined, "matrix")).status, 200);
  const initial = copy(library);
  const raw = wire(initial);
  const ordinary = serializeChartDocument(readChartWorkDocument(raw).visual);
  await issue(await send(targetId, raw, 0, "create", { ...sampleHeaders, [intervalChartWorkHeader]: intervalChartWorkMode }), 403, "LIBRARY_REQUIRED");
  await issue(await send(targetId, raw, 0, "create", joinedMatrix), 403, "PRIVATE_INTERVAL_CHART_REQUIRED");
  await issue(await send(targetId, raw, 0, "create", { ...joinedChart, "X-WildBench-Library": "different" }), 409, "LIBRARY_CHANGED");
  const swapped = structuredClone(initial);
  [swapped.privateOrigin.rows[0].sourceRowId, swapped.privateOrigin.rows[1].sourceRowId] =
    [swapped.privateOrigin.rows[1].sourceRowId, swapped.privateOrigin.rows[0].sourceRowId];
  const relabeled = structuredClone(initial);
  relabeled.privateOrigin.rows[0].originalRankRange = "替换名次";
  const roleSwapped = structuredClone(initial);
  [roleSwapped.privateOrigin.sourceColumns.low, roleSwapped.privateOrigin.sourceColumns.value] =
    [roleSwapped.privateOrigin.sourceColumns.value, roleSwapped.privateOrigin.sourceColumns.low];
  const replaced = structuredClone(initial);
  replaced.document.spec.rows[0].value.samples = null;
  for (const forged of [copy("different"), copy(library, sourceId, 2), copy(library, olderId),
    swapped, relabeled, roleSwapped, replaced]) {
    await conflict(await send(targetId, wire(forged), 0, "create"));
    assert.equal(store.get(targetId), null);
  }
  await conflict(await send(targetId, raw, 0, "create", joinedChart, "chart", { title: "伪目录标题" }));
  const created = await send(targetId, raw, 0, "create");
  assert.equal(created.status, 200);
  const first = await created.json() as Receipt;
  assert.deepEqual(first, { snapshot: { id: targetId, version: 1, body: { id: targetId, kind: "chart", document: raw } }, replayed: false });
  const summary = store.directory().find(item => item.id === targetId);
  assert.deepEqual([summary?.title, summary?.count, summary?.kind, summary?.version], ["合成同名区间", 2, "chart", 1]);
  const one = wire(copy(library, sourceId, 1, [ids[1]]));
  assert.equal((await send("protected-second-only", one, 0, "create-second-only")).status, 200);
  assert.deepEqual(readProtectedIntervalDocument(one).privateOrigin.rows.map(row => [row.sourceRowId, row.sourceObservation]),
    [[ids[1], 2]]);
  assert.equal(store.directory().find(item => item.id === "protected-second-only")?.count, 1);
  await issue(await get(targetId, sampleHeaders), 403, "LIBRARY_REQUIRED");
  await issue(await get(targetId, joined), 403, "PRIVATE_INTERVAL_CHART_REQUIRED");
  await issue(await get(targetId, joined, "/history"), 403, "PRIVATE_INTERVAL_CHART_REQUIRED");
  await issue(await send(targetId, ordinary, 1, "downgrade", joined), 403, "PRIVATE_INTERVAL_CHART_REQUIRED");
  await conflict(await send(targetId, ordinary, 1, "downgrade"));

  const advanced = writeIntervalMatrixWorkDocument({ ...payload, draft: { ...payload.draft,
    spec: { ...payload.draft.spec, title: "来源第二版" },
  } });
  assert.equal((await send(sourceId, advanced, 1, "source-v2", joinedMatrix, "matrix")).status, 200);
  await conflict(await send("fresh-stale-copy", raw, 0, "create-stale"));
  const replayed = await send(targetId, raw, 0, "create");
  assert.equal(replayed.status, 200);
  assert.deepEqual(await replayed.json(), { snapshot: first.snapshot, replayed: true });
  await issue(await send(targetId, one, 0, "create"), 409, "OPERATION_CONFLICT");
  const receipt = await get(targetId, { ...joined, "X-WildBench-Operation": "create",
    "X-WildBench-Receipt-Kind": "chart" }, "/receipt");
  assert.deepEqual(await receipt.json(), { version: 1, acceptedVersion: 1 });

  const edit = structuredClone(initial);
  edit.document.spec.title = "编辑后仍保留区间源";
  edit.document.spec.rows.reverse();
  edit.document.spec.rows[0].value.value = 3;
  edit.document.spec.rows[0].value.samples = 0;
  edit.document.spec.rows[1].value.samples = null;
  edit.document.appearance.theme = "dark";
  const edited = await send(targetId, wire(edit), 1, "edit");
  assert.equal(edited.status, 200);
  const updated = (await edited.json() as Receipt).snapshot;
  assert.equal(updated.version, 2);
  assert.deepEqual(readProtectedIntervalDocument(updated.body.document), edit);
  const projected = readChartWorkDocument(updated.body.document);
  assert.equal(projected.kind, "protected-interval");
  if (projected.kind !== "protected-interval") throw new Error("fixture");
  assert.deepEqual(projected.visual.spec.rows.map(row => [row.value, row.samples, row.rankRange]),
    [[3, 0, "第5-7（开放）"], [0, null, "并列 2–4"]]);
  assert.equal(store.directory().find(item => item.id === targetId)?.title, "编辑后仍保留区间源");

  const newAxis = structuredClone(edit);
  newAxis.document.spec.measure.unit = "s";
  const renamed = structuredClone(edit);
  renamed.document.spec.rows[0].value.provider = "不是原厂";
  for (const forged of [swapped, relabeled, roleSwapped, newAxis, renamed]) {
    await conflict(await send(targetId, wire(forged), 2, "edit-forged"));
  }
  assert.equal((await send("ordinary-native", ordinary, 0, "ordinary-create", sampleHeaders)).status, 200);
  await conflict(await send("ordinary-native", raw, 1, "ordinary-retrofit"));
  assert.equal((await get("ordinary-native", sampleHeaders)).status, 200);
  assert.deepEqual(store.history(targetId).map(item => item.version), [2, 1]);

  await issue(await recover(joinedMatrix), 403, "PRIVATE_INTERVAL_CHART_REQUIRED");
  const restored = await recover();
  assert.equal(restored.status, 200);
  const last = (await restored.json() as Receipt).snapshot;
  assert.equal(last.version, 3);
  assert.equal(last.body.document, raw);
  assert.equal(store.get(sourceId)?.body.document, advanced);
  const sourceTrashed = await app.request(book(sourceId, "/trash"), {
    method: "POST", headers: { ...joinedMatrix, "Content-Type": "application/json" },
    body: JSON.stringify({ baseVersion: 2, trashed: true }),
  });
  assert.equal(sourceTrashed.status, 200);
  await conflict(await send("fresh-trashed-copy", wire(copy(library, sourceId, 3)), 0, "create-trashed"));
  assert.equal(store.get("fresh-trashed-copy"), null);

  store.close();
  store = undefined;
  store = new WorkStore(dir, { create: false });
  app = createApi(build, store);
  const reopened = await get(targetId);
  assert.equal(reopened.status, 200);
  assert.deepEqual(await reopened.json(), last);
  assert.deepEqual(store.history(targetId).map(item => item.version), [3, 2, 1]);
  assert.equal(store.directory().find(item => item.id === targetId)?.title, "合成同名区间");
});
