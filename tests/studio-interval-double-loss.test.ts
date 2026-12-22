import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { prepareStudioIntervalMatrix, readStudioIntervalMatrix, saveStudioIntervalItem,
  StudioIntervalSaveUnconfirmed, verifyStudioIntervalSave } from "../src/app/builder/studio/_matrix/studio-interval-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode, writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";
import { itemsRoute, type Item } from "../src/shared/work-items";

test("interval v3 double loss is reconciled only by exact same-operation receipt, never replaying a successful edit", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-interval-double-loss-"));
  const store = new WorkStore(dir), library = libraryIdentity(store).id, id = "protected-interval-double-loss";
  const app = createApi({ version: "test", buildId: "interval-double-loss" }, store);
  const chart = readChartSpec(JSON.stringify({
    kind: "interval", title: "合成区间", description: "作者原文", source: "合成", referenceUrl: "#",
    measure: { label: "原延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    rows: [
      { name: "同名", provider: "合成", low: -2, value: 0, high: 2, samples: 0, rankRange: "并列 2–4" },
      { name: "同名", provider: "合成", low: 1, value: 2, high: 8, samples: null, rankRange: "第5–7" },
    ],
  }));
  if (chart.kind !== "interval") throw new Error("invalid setup");
  const { payload } = planEditableIntervalMatrixCopy(chart, undefined, (dimension, i) => dimension + "-receipt-" + i);
  const raw = writeIntervalMatrixWorkDocument(payload);
  const body = { id, kind: "matrix", document: raw } as const, base: Item = { id, version: 1, body };
  store.save({ id, body, baseVersion: 0, operationId: "synth-interval-v1" }, undefined, undefined, library);
  const draft = readStudioIntervalMatrix(raw);
  const valueColumn = draft.columnIds!.indexOf(draft.intervalTransfer!.columnIds.value);
  const next = prepareStudioIntervalMatrix({ ...draft, spec: { ...draft.spec, rows: draft.spec.rows.map((row, i) =>
    i === 1 ? { ...row, values: row.values.map((value, column) => column === valueColumn ? 3 : value) } : row) } }).raw;
  bindLibrary(library);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  let remainingBrokenReads = 0, puts = 0;
  const receipts: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    url.pathname = url.pathname.slice(apiPrefix.length);
    assert.ok(url.pathname.startsWith(itemsRoute + "/" + id));
    assert.equal(new Headers(init?.headers).get(intervalMatrixWorkHeader), intervalMatrixWorkMode);
    if (init?.method === "PUT") {
      puts++;
      const response = await app.request(url, init);
      assert.equal(response.status, 200);
      remainingBrokenReads = 2; // Covers the transport's existing read-only retry.
      throw new Error("synthetic lost acknowledgement after the real SQLite commit");
    }
    if (url.pathname.endsWith("/receipt")) receipts.push(new Headers(init?.headers).get("X-WildBench-Operation") ?? "missing");
    else if (remainingBrokenReads > 0) {
      remainingBrokenReads--;
      throw new Error("synthetic lost exact reads");
    }
    return app.request(url, init);
  };
  const operationId = "synth-interval-edit";
  await assert.rejects(verifyStudioIntervalSave(library, base, next, operationId), StudioIntervalSaveUnconfirmed);
  assert.equal(puts, 0);
  assert.deepEqual(receipts, []);
  await assert.rejects(saveStudioIntervalItem(library, base, next, operationId), StudioIntervalSaveUnconfirmed);
  assert.equal(puts, 1);
  assert.equal(remainingBrokenReads, 0);
  assert.deepEqual(receipts, []);
  assert.equal(store.get(id)?.version, 2);

  await assert.rejects(saveStudioIntervalItem(library, base, next, "other-operation"), StudioIntervalSaveUnconfirmed);
  assert.deepEqual(receipts, ["other-operation"]);
  assert.equal(puts, 1);
  const resolved = await saveStudioIntervalItem(library, base, next, operationId);
  assert.equal(resolved.version, 2);
  assert.equal(resolved.body.document, next);
  assert.deepEqual(await verifyStudioIntervalSave(library, base, next, operationId), resolved);
  assert.deepEqual(receipts, ["other-operation", operationId, operationId]);
  assert.equal(puts, 1);
  assert.deepEqual(store.history(id).map(entry => entry.version), [2, 1]);
  assert.equal(store.history(id)[1].body.document, raw);
});
