import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { JoinedMatrices } from "../src/app/builder/studio/_matrix/joined-matrices";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode, writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";
import { itemsRoute } from "../src/shared/work-items";

test("joined interval keeps same exact op after double loss; only verification moves save/undo/redo history", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-joined-interval-pending-"));
  const store = new WorkStore(dir);
  const library = libraryIdentity(store).id, id = "pending-interval-original", other = "pending-interval-other";
  const app = createApi({ version: "test", buildId: "joined-interval-pending" }, store);
  const chart = readChartSpec(JSON.stringify({
    kind: "interval", title: "同名区间", description: "作者说明仍在", source: "合成", referenceUrl: "#",
    measure: { label: "原延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    rows: [
      { name: "同名", provider: "合成厂", low: -2, value: 0, high: 2, samples: 0, rankRange: "并列 2–4" },
      { name: "同名", provider: "合成厂", low: 1, value: 2, high: 8, samples: null, rankRange: "第5–7" },
    ],
  }));
  if (chart.kind !== "interval") throw new Error("fixture");
  const { payload } = planEditableIntervalMatrixCopy(chart, undefined, (d, i) => d + "-joined-pending-" + i);
  const original = writeIntervalMatrixWorkDocument(payload);
  for (const work of [id, other]) store.save({ id: work, body: { id: work, kind: "matrix", document: original },
    baseVersion: 0, operationId: "seed-" + work }, undefined, undefined, library);
  const actualFetch = globalThis.fetch, storage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const bookmarks = new Map<string, string>();
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: (key: string) => bookmarks.get(key) ?? null, setItem: (key: string, value: string) => bookmarks.set(key, value),
  } });
  bindLibrary(library);
  t.after(() => {
    bindLibrary();
    globalThis.fetch = actualFetch;
    if (storage) Object.defineProperty(globalThis, "sessionStorage", storage);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  let failAfterPut = false, failReceipt = false, brokenReads = 0;
  const puts: { operationId: string; baseVersion: number }[] = [], receipts: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    url.pathname = url.pathname.slice(apiPrefix.length);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (url.pathname.startsWith(itemsRoute + "/" + id)) assert.equal(headers.get(intervalMatrixWorkHeader), intervalMatrixWorkMode);
    if (init?.method === "PUT") {
      puts.push(JSON.parse(String(init.body)));
      const response = await app.request(url, init);
      assert.equal(response.status, 200);
      if (failAfterPut) {
        failAfterPut = false;
        brokenReads = 2;
        throw new Error("synthetic lost acknowledgment after real commit");
      }
      return response;
    }
    if (url.pathname.endsWith("/receipt")) {
      receipts.push(headers.get("X-WildBench-Operation") ?? "missing");
      if (failReceipt) { failReceipt = false; throw new Error("synthetic lost receipt"); }
    } else if (url.pathname === itemsRoute + "/" + id && brokenReads > 0) {
      brokenReads--;
      throw new Error("synthetic lost exact body");
    }
    return app.request(url, init);
  };

  const studio = await JoinedMatrices.open(library, id), base = studio.saved.draft;
  const pendingReceipt = () => studio.pendingIntervalReceipt;
  const valueColumn = base.columnIds!.indexOf(base.intervalTransfer!.columnIds.value);
  const next = studio.prepare({ ...base, spec: { ...base.spec, rows: base.spec.rows.map((row, i) => i === 1
    ? { ...row, values: row.values.map((n, c) => c === valueColumn ? 3 : n) } : row) } });
  failAfterPut = true;
  await assert.rejects(studio.save(id, base, next), /未能核实区间矩阵保存/);
  assert.equal(studio.version, 1);
  assert.equal(studio.saved.raw, original);
  assert.deepEqual(pendingReceipt(), { targetId: id, baseVersion: 1, wire: next.raw, action: "edit" });
  assert.equal(store.get(id)?.version, 2);
  assert.deepEqual(receipts, []);
  await assert.rejects(studio.save(id, base, next), /尚未核实/);
  await assert.rejects(studio.refresh(), /尚未核实/);
  await assert.rejects(studio.select(other), /尚未核实/);
  bindLibrary("another-synthetic-library");
  assert.equal(pendingReceipt(), undefined);
  await assert.rejects(studio.verifyPendingIntervalReceipt(), /已切换工作库/);
  bindLibrary(library);
  assert.equal(puts.length, 1);

  failReceipt = true;
  await assert.rejects(studio.verifyPendingIntervalReceipt(), /未能核实区间矩阵保存/);
  assert.equal(pendingReceipt()?.action, "edit");
  assert.equal(studio.version, 1);
  await studio.verifyPendingIntervalReceipt();
  assert.equal(pendingReceipt(), undefined);
  assert.equal(studio.canUndo, true);
  assert.equal(studio.version, 2);
  assert.equal(studio.saved.raw, next.raw);
  assert.deepEqual(receipts, [puts[0].operationId, puts[0].operationId]);

  failAfterPut = true;
  await assert.rejects(studio.undo(), /未能核实区间矩阵保存/);
  assert.equal(pendingReceipt()?.action, "undo");
  assert.equal(studio.version, 2);
  assert.equal(studio.canRedo, false);
  await studio.verifyPendingIntervalReceipt();
  assert.equal(studio.version, 3);
  assert.equal(studio.saved.raw, original);
  assert.equal(studio.canRedo, true);
  assert.equal(studio.canUndo, false);

  failAfterPut = true;
  await assert.rejects(studio.redo(), /未能核实区间矩阵保存/);
  assert.equal(pendingReceipt()?.action, "redo");
  assert.equal(studio.version, 3);
  await studio.verifyPendingIntervalReceipt();
  assert.equal(studio.version, 4);
  assert.equal(studio.saved.raw, next.raw);
  assert.equal(studio.canUndo, true);
  assert.deepEqual(receipts, [puts[0].operationId, puts[0].operationId, puts[1].operationId, puts[2].operationId]);

  failAfterPut = true;
  await assert.rejects(studio.undo(), /未能核实区间矩阵保存/);
  assert.equal(pendingReceipt()?.action, "undo");
  await studio.abandonPendingIntervalReceipt(); // Read-only: no claim the original write was rolled back.
  assert.equal(pendingReceipt(), undefined);
  assert.equal(studio.version, 5);
  assert.equal(studio.saved.raw, original);
  assert.equal(studio.canUndo, false);
  assert.equal(studio.canRedo, false);
  assert.deepEqual(puts.map(put => put.baseVersion), [1, 2, 3, 4]);
  assert.equal(new Set(puts.map(put => put.operationId)).size, 4);
  assert.deepEqual(store.history(id).map(item => item.version), [5, 4, 3, 2, 1]);
  assert.equal(store.get(other)?.version, 1);
});
