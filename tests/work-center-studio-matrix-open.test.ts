import assert from "node:assert/strict";
import { test } from "node:test";
import { centerIntervalNotice, isCenterIntervalDenied, ordinaryCenterItem, verifyCenterStudioMatrix } from "../src/app/builder/studio/center-studio-open";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { workClient } from "../src/app/builder/studio/work-client";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode, writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute, migrationRoute, type Item } from "../src/shared/work-items";
import { workRoute, type WorkSummary } from "../src/shared/work-library";

const library = "synthetic-joined-library";
const id = "interval-original-choice";
const row: WorkSummary = {
  id, version: 3, kind: "matrix", title: "同名标题", trashed: false, count: 1, updatedAt: "2026-12-22T00:00:00.000Z", lastOpened: null,
};
const other = { ...row, id: "interval-lookalike" };
const document = writeIntervalMatrixWorkDocument(planEditableIntervalMatrixCopy({
  kind: "interval", title: row.title, description: "作者原文", source: "合成", referenceUrl: "#",
  measure: { label: "延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false },
  rows: [{ name: "同名", provider: "同厂", low: -1, value: 0, high: 1, samples: 0, rankRange: "原始 2–4" }],
}, undefined, (kind, i) => kind + "-native-" + i).payload);
const detail: Item = { id, version: 3, body: { id, kind: "matrix", document } };
const snapshot = { current: detail, items: [row, other], rankings: [], batches: [] };

test("selecting a private interval starts with passive directory reads and only returns a joined Studio link identity", async t => {
  const before = globalThis.fetch;
  let details = 0;
  const methods: string[] = [];
  t.after(() => { bindLibrary(); globalThis.fetch = before; });
  bindLibrary(library);
  globalThis.fetch = async (input, init) => {
    methods.push(init?.method ?? "GET");
    const path = String(input);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (path === apiPrefix + itemsRoute) return Response.json({ items: [row, other] });
    if (path === apiPrefix + workRoute) return Response.json({ items: [] });
    if (path === apiPrefix + migrationRoute) return Response.json({ batches: [] });
    if (path === apiPrefix + itemsRoute + "/" + id) {
      assert.equal(headers.get(intervalMatrixWorkHeader), intervalMatrixWorkMode);
      details++;
      return Response.json(detail);
    }
    throw new Error("Unexpected path " + path);
  };
  const initial = await workClient.directory(undefined, "list");
  assert.equal(initial.current, null);
  assert.deepEqual(initial.items, [row, other]);
  assert.equal(details, 0);
  assert.deepEqual(await verifyCenterStudioMatrix(library, row, () => true), { id, library, version: 3 });
  assert.equal(details, 1);
  assert.ok(methods.every(method => method === "GET"));
  assert.equal(ordinaryCenterItem(detail), null);
  const plain = { ...detail, body: { ...detail.body, document: '{"version":1,"spec":{"kind":"baseline"}}' } };
  assert.equal(ordinaryCenterItem(plain), plain);
  assert.match(centerIntervalNotice, /历史恢复不支持/);
  assert.equal(isCenterIntervalDenied(new Error("请求未完成：PRIVATE_INTERVAL_WORK_REQUIRED")), true);
});

test("active version, exact inner identity, and current selection must all survive the read", async () => {
  const ready = () => true;
  for (const inconsistent of [
    { ...snapshot, items: [other] },
    { ...snapshot, items: [{ ...row, version: 4 }, other] },
    { ...snapshot, items: [{ ...row, trashed: true }, other] },
    { ...snapshot, items: [row, row, other] },
    { ...snapshot, current: { ...detail, body: { ...detail.body, id: other.id } } },
    { ...snapshot, current: { ...detail, version: 4 } },
  ]) {
    await assert.rejects(verifyCenterStudioMatrix(library, row, ready, { library: () => library,
      exact: async asked => { assert.equal(asked, id); return inconsistent; } }), /请刷新后重新选择/);
  }
  let current = true;
  await assert.rejects(verifyCenterStudioMatrix(library, row, () => current, { library: () => library,
    exact: async () => { current = false; return snapshot; } }), /当前选择已变化/);
  let joined = library;
  await assert.rejects(verifyCenterStudioMatrix(library, row, ready, { library: () => joined,
    exact: async () => { joined = "other-library"; return snapshot; } }), /工作库或当前选择已变化/);
  let reads = 0;
  const wrongLibrary = { library: () => "other-library", exact: async () => { reads++; return snapshot; } };
  await assert.rejects(verifyCenterStudioMatrix(library, row, ready, wrongLibrary), /工作库或当前选择已变化/);
  assert.equal(reads, 0);
});
