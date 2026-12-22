import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { readMatrixFile, serializeIntervalMatrixCodec, serializeMatrixFile, type IntervalMatrixCodec } from "../src/shared/matrix-document";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode, readIntervalMatrixWorkDocument,
  writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";
import { publishMatrixDocument } from "../src/shared/matrix-publication-snapshot";
import { itemsRoute, normalizeDocument, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const id = "interval-matrix-private";
const token = (kind: "row" | "column", i: number) => kind + "-private-" + i;
const build = { version: "test", buildId: "interval-matrix-private-v3" };
type Receipt = { snapshot: Item; replayed: boolean };

function fixture() {
  const spec = readChartSpec(JSON.stringify({
    kind: "interval", title: "同名名次区间", description: "作者原文", source: "合成来源", referenceUrl: "#",
    measure: { label: "甲".repeat(60), unit: "ms", format: "number", better: "lower", scale: "linear", reversed: true },
    rows: [
      { name: "同名", provider: "同厂", low: -2, value: 0, high: 2, samples: 0, rankRange: "并列 2–4" },
      { name: "同名", provider: "同厂", low: 1, value: 2, high: 8, samples: null, rankRange: "第5-7（开放）" },
    ],
  }));
  if (spec.kind !== "interval") throw new Error("fixture");
  return planEditableIntervalMatrixCopy(spec, undefined, token).payload;
}

function entries(payload: IntervalMatrixCodec) {
  const { draft, intervalTransfer } = payload;
  const ranges = new Map(intervalTransfer.rankRanges.map(row => [row.rowId, row.text]));
  const roles = ["low", "value", "high", "samples"] as const;
  return draft.spec.rows.map((row, i) => {
    const id = draft.rowIds![i];
    return [id, row.sourceObservation, ranges.get(id),
      ...roles.map(role => row.values[draft.columnIds!.indexOf(intervalTransfer.columnIds[role])])];
  });
}

function existingV4() {
  const box = readChartSpec(JSON.stringify({
    kind: "box", title: "既有箱线", description: "合成原文", source: "合成来源", referenceUrl: "#",
    measure: { label: "甲".repeat(50), unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    whiskerPercentiles: [12.5, 85], rows: [{ name: "同名", provider: "同厂", low: -1, q1: 0, median: 4, q3: 6, high: 6 }],
  }));
  return serializeMatrixFile(editableChartCopy(box, undefined, token).draft);
}

test("ordinary matrix readers, publication and portable import still refuse protected v3", () => {
  const fixturePayload = fixture();
  const raw = writeIntervalMatrixWorkDocument(fixturePayload);
  assert.equal(normalizeDocument("matrix", raw, "private-work"), raw);
  const { presentation: _view, artwork: _art, ...compact } = fixturePayload.draft;
  void _view; void _art;
  const loaded = readIntervalMatrixWorkDocument(normalizeDocument("matrix",
    serializeIntervalMatrixCodec({ ...fixturePayload, draft: compact }), "private-work"));
  assert.deepEqual(loaded.draft.artwork, { logos: [], entries: [] });
  assert.equal(loaded.draft.presentation?.viewMode, "table");
  assert.deepEqual(entries(loaded), entries(fixturePayload));
  assert.throws(() => readMatrixFile(raw), /不支持区间矩阵/);
  assert.throws(() => normalizeDocument("matrix", raw), /不支持区间矩阵/);
  assert.throws(() => publishMatrixDocument(raw), /不支持区间矩阵/);
  const portable = JSON.stringify({ id, version: 1, body: { id, kind: "matrix", document: raw } });
  assert.throws(() => readPortable(portable), /不支持区间矩阵/);
  const v4 = existingV4(), v1 = serializeMatrixFile(fixturePayload.draft);
  assert.equal(JSON.parse(v4).version, 4);
  assert.equal(JSON.parse(v1).version, 1);
  for (const existing of [v1, v4]) {
    assert.equal(normalizeDocument("matrix", existing, "private-work"), normalizeDocument("matrix", existing));
  }
  assert.throws(() => normalizeDocument("matrix", JSON.stringify({ ...JSON.parse(raw), version: 1 }), "private-work"), /区间矩阵 v3/);
});

test("private v3 SQLite route freezes role, original ranks and stable identity across edits, history and cold open", async t => {
  const location = mkdtempSync(join(tmpdir(), "wildbench-interval-private-"));
  let store = new WorkStore(location);
  t.after(() => { store.close(); rmSync(location, { recursive: true, force: true }); });
  let api = createApi(build, store);
  const library = libraryIdentity(store).id;
  const joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const privateHeaders = { ...joined, [intervalMatrixWorkHeader]: intervalMatrixWorkMode };
  const path = (workId: string, action = "") => "http://127.0.0.1" + itemsRoute + "/" + workId + action;
  const get = (workId: string, headers: Record<string, string> = privateHeaders) => api.request(path(workId), { headers });
  const write = (workId: string, document: string, baseVersion: number, operationId: string,
    headers: Record<string, string> = privateHeaders) => api.request(path(workId), {
    method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ baseVersion, operationId, body: { id: workId, kind: "matrix", document } }),
  });
  const recover = (headers: Record<string, string>) => api.request(path(id, "/recover"), {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ baseVersion: 2, targetVersion: 1, operationId: "restore-private-r1" }),
  });
  async function error(response: Response, status: number, reason: string) {
    assert.equal(response.status, status);
    assert.deepEqual(Object.keys(await response.clone().json() as object).includes("snapshot"), false);
    assert.equal((await response.json() as { error: string }).error, reason);
  }

  const original = fixture(), raw = writeIntervalMatrixWorkDocument(original);
  const { presentation: _view, artwork: _art, ...compact } = original.draft;
  void _view; void _art;
  const pending = serializeIntervalMatrixCodec({ ...original, draft: compact });
  const firstStored = normalizeDocument("matrix", pending, "private-work");
  assert.throws(() => store.save({ id, baseVersion: 0, operationId: "no-private-library",
    body: { id, kind: "matrix", document: raw } }), /加入工作库/);
  assert.equal(store.get(id), null);
  await error(await write(id, pending, 0, "new-private", sampleHeaders), 403, "LIBRARY_REQUIRED");
  await error(await write(id, pending, 0, "new-private", joined), 403, "PRIVATE_INTERVAL_WORK_REQUIRED");
  await error(await write(id, pending, 0, "new-private", { ...privateHeaders, "X-WildBench-Library": "other-library" }),
    409, "LIBRARY_CHANGED");
  await error(await write(id, JSON.stringify({ ...JSON.parse(raw), publicMeasurements: [] }), 0, "new-private"), 422, "INVALID");
  assert.equal(store.get(id), null);
  const first = await write(id, pending, 0, "new-private");
  assert.equal(first.status, 200);
  const accepted = await first.json() as Receipt;
  assert.equal(accepted.snapshot.body.document, firstStored);
  assert.equal(accepted.snapshot.version, 1);
  assert.equal(accepted.replayed, false);
  assert.deepEqual(entries(readIntervalMatrixWorkDocument(firstStored)), entries(original));
  const replay = await write(id, firstStored, 0, "new-private");
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), { ...accepted, replayed: true });
  assert.equal(store.history(id).length, 1);
  await error(await get(id, sampleHeaders), 403, "LIBRARY_REQUIRED");
  await error(await get(id, joined), 403, "PRIVATE_INTERVAL_WORK_REQUIRED");
  assert.equal((await get(id)).status, 200);

  const edited = readIntervalMatrixWorkDocument(firstStored);
  edited.draft.spec.title = "编辑标题";
  edited.draft.rowIds!.reverse();
  edited.draft.columnIds!.reverse();
  edited.draft.spec.measures = edited.draft.spec.measures.reverse().map((m, i) => ({ ...m, label: "列显示名 " + i }));
  edited.draft.spec.rows = edited.draft.spec.rows.reverse().map((row, i) => ({
    ...row, values: row.values.reverse().map((v, j) => i === 0 && j === 2 ? 3 : v),
  }));
  const secondRaw = writeIntervalMatrixWorkDocument(edited);
  const second = await write(id, secondRaw, 1, "edit-private");
  assert.equal(second.status, 200);
  assert.deepEqual(entries(readIntervalMatrixWorkDocument((await second.json() as Receipt).snapshot.body.document)), [
    ["row-private-1", 2, "第5-7（开放）", 1, 3, 8, null], ["row-private-0", 1, "并列 2–4", -2, 0, 2, 0],
  ]);

  const rankSwap = structuredClone(edited);
  [rankSwap.intervalTransfer.rankRanges[0].text, rankSwap.intervalTransfer.rankRanges[1].text] =
    [rankSwap.intervalTransfer.rankRanges[1].text, rankSwap.intervalTransfer.rankRanges[0].text];
  const rowSwap = structuredClone(edited);
  rowSwap.draft.spec.rows.reverse();
  const columnSwap = structuredClone(edited);
  const map = columnSwap.intervalTransfer.columnIds;
  [map.low, map.high] = [map.high, map.low];
  const lower = columnSwap.draft.columnIds!.indexOf(map.low), upper = columnSwap.draft.columnIds!.indexOf(map.high);
  for (const { values } of columnSwap.draft.spec.rows) [values[lower], values[upper]] = [values[upper], values[lower]];
  const axis = structuredClone(edited);
  axis.intervalTransfer.sourceMeasure.reversed = false;
  for (const measure of axis.draft.spec.measures) measure.reversed = false;
  const dropped = structuredClone(edited);
  const removed = dropped.draft.rowIds!.pop();
  dropped.draft.spec.rows.pop();
  dropped.intervalTransfer.rankRanges = dropped.intervalTransfer.rankRanges.filter(row => row.rowId !== removed);
  const author = structuredClone(edited);
  author.draft.spec.description = "不应自动替换原作者";
  for (const after of [rankSwap, rowSwap, columnSwap, axis, dropped, author]) {
    await error(await write(id, writeIntervalMatrixWorkDocument(after), 2, "refused-private-edit"), 409, "INTERVAL_MATRIX_SOURCE_CONFLICT");
  }
  const oldV1 = serializeMatrixFile(original.draft);
  await error(await write(id, oldV1, 2, "no-downgrade"), 409, "INTERVAL_MATRIX_SOURCE_CONFLICT");
  await error(await write(id, oldV1, 2, "no-downgrade", joined), 403, "PRIVATE_INTERVAL_WORK_REQUIRED");
  await error(await write(id, existingV4(), 2, "no-box-override"), 409, "BOX_SOURCE_CONFLICT");
  assert.equal(store.history(id).length, 2);
  assert.equal(store.get(id)?.body.document, secondRaw);
  assert.equal((await write("legacy-matrix", oldV1, 0, "legacy-v1", joined)).status, 200);
  await error(await write("legacy-matrix", raw, 1, "no-upgrade"), 409, "INTERVAL_MATRIX_SOURCE_CONFLICT");
  const v4 = existingV4();
  assert.equal((await write("existing-box-matrix", v4, 0, "legacy-v4", joined)).status, 200);
  await error(await write("existing-box-matrix", raw, 1, "no-interval-override"), 409, "BOX_SOURCE_CONFLICT");
  assert.equal(store.get("legacy-matrix")?.body.document, oldV1);
  assert.equal(store.get("existing-box-matrix")?.body.document, v4);
  await error(await recover(joined), 403, "PRIVATE_INTERVAL_WORK_REQUIRED");
  const restored = await recover(privateHeaders);
  assert.equal(restored.status, 200);
  assert.equal((await restored.json() as Receipt).snapshot.body.document, firstStored);

  store.close();
  store = new WorkStore(location, { create: false });
  api = createApi(build, store);
  const cold = await get(id);
  assert.equal(cold.status, 200);
  const reopened = await cold.json() as Item;
  assert.equal(reopened.version, 3);
  assert.equal(reopened.body.document, firstStored);
  assert.deepEqual(entries(readIntervalMatrixWorkDocument(reopened.body.document)), [
    ["row-private-0", 1, "并列 2–4", -2, 0, 2, 0], ["row-private-1", 2, "第5-7（开放）", 1, 2, 8, null],
  ]);
  assert.deepEqual(store.directory().filter(row => row.id === id).map(row => [row.title, row.count]), [["同名名次区间", 2]]);
});
