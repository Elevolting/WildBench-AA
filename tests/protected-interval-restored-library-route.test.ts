import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { ProtectedIntervalRestoreRequired, restore, WorkStore } from "../src/backend/work-library/store";
import { defaultChartAppearance, serializeChartDocument } from "../src/shared/charts/chart-document";
import { intervalChartWorkHeader, intervalChartWorkMode } from "../src/shared/charts/chart-work-document";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { createProtectedIntervalDocument, serializeProtectedIntervalDocument } from "../src/shared/charts/protected-interval-document";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode, writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";
import { itemsRoute } from "../src/shared/work-items";
import { sampleHeaders, type WorkSummary } from "../src/shared/work-library";

test("whole-library copy retains native interval bytes but cannot open, edit, recover or replay them under an unverified new library ID", async t => {
  const root = mkdtempSync(join(tmpdir(), "m17-interval-restore-route-"));
  const original = new WorkStore(join(root, "origin"));
  let restored: WorkStore | undefined = undefined;
  t.after(() => { restored?.close(); original.close(); rmSync(root, { recursive: true, force: true }); });
  const originId = libraryIdentity(original).id;
  const target = "target-private-interval", source = "source-private-v3", legacy = "ordinary-native-legacy";
  const build = { version: "test", buildId: "isolated-private-interval-restore" };
  const oldApi = createApi(build, original);
  const spec = readChartSpec(JSON.stringify({
    kind: "interval", title: "合成同名", description: "作者原话", source: "合成来源", referenceUrl: "#",
    measure: { label: "延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    rows: [
      { name: "同名", provider: "同厂", low: -2, value: 0, high: 9, samples: 0, rankRange: "并列 2–4" },
      { name: "同名", provider: "同厂", low: 1, value: 2, high: 8, samples: null, rankRange: "第5-7（开放）" },
    ],
  }));
  if (spec.kind !== "interval") throw new Error("fixture");
  const { payload } = planEditableIntervalMatrixCopy(spec, undefined, (kind, index) => kind + "-synth-private-" + index);
  const wrapper = createProtectedIntervalDocument({ ...payload.draft, intervalTransfer: payload.intervalTransfer },
    { library: originId, id: source, version: 1 }, payload.draft.rowIds!);
  const wire = serializeProtectedIntervalDocument(wrapper);
  const edited = structuredClone(wrapper);
  edited.document.spec.rows[1].value.value = 7;
  const changed = serializeProtectedIntervalDocument(edited);
  const portable = serializeChartDocument({ spec, appearance: defaultChartAppearance });

  const headers = (library: string, mode: "ordinary" | "chart" | "matrix" = "chart") => ({
    ...sampleHeaders, "X-WildBench-Library": library, "Content-Type": "application/json",
    ...(mode === "chart" ? { [intervalChartWorkHeader]: intervalChartWorkMode } :
      mode === "matrix" ? { [intervalMatrixWorkHeader]: intervalMatrixWorkMode } : {}),
  });
  function request(app: typeof oldApi, library: string, id = "", suffix = "", method = "GET", body?: unknown,
    extra: Record<string, string> = {}, mode: "ordinary" | "chart" | "matrix" = "chart") {
    return app.request("http://localhost" + itemsRoute + (id ? "/" + id : "") + suffix, {
      method, headers: { ...headers(library, mode), ...extra },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  const chartBody = (document: string, baseVersion: number, operationId: string, id = target) =>
    ({ body: { id, kind: "chart", document }, baseVersion, operationId });
  const recoverBody = (baseVersion: number, operationId: string) => ({ baseVersion, targetVersion: 1, operationId });
  const proofHeaders = { "X-WildBench-Operation": "first-save", "X-WildBench-Receipt-Kind": "chart" };

  assert.equal((await request(oldApi, originId, source, "", "PUT", { body: { id: source, kind: "matrix",
    document: writeIntervalMatrixWorkDocument(payload) }, baseVersion: 0, operationId: "source-create" }, {}, "matrix")).status, 200);
  assert.equal((await request(oldApi, originId, target, "", "PUT", chartBody(wire, 0, "first-save"))).status, 200);
  assert.equal((await request(oldApi, originId, legacy, "", "PUT", chartBody(portable, 0, "ordinary-create", legacy), {}, "ordinary")).status, 200);
  assert.equal((await request(oldApi, originId, target, "", "PUT", chartBody(changed, 1, "edit-same-library"))).status, 200);
  const history = await request(oldApi, originId, target, "/history");
  assert.equal(history.status, 200);
  assert.deepEqual((await history.json() as { versions: { version: number }[] }).versions.map(x => x.version), [2, 1]);
  const ack = await request(oldApi, originId, target, "/receipt", "GET", undefined, proofHeaders, "ordinary");
  assert.deepEqual(await ack.json(), { version: 2, acceptedVersion: 1 });
  const recover = await request(oldApi, originId, target, "/recover", "POST", recoverBody(2, "undo-same-library"));
  assert.equal(recover.status, 200, await recover.text());
  const before = original.history(target);
  assert.deepEqual(before.map(row => row.body.document), [wire, changed, wire]);

  const backup = original.backup(join(root, "backups"));
  const beforeBackup = readFileSync(backup);
  const destination = join(root, "fresh-directory");
  restore(backup, destination);
  restored = new WorkStore(destination, { create: false });
  const newApi = createApi(build, restored);
  const fresh = libraryIdentity(restored).id;
  assert.notEqual(fresh, originId);
  assert.deepEqual(restored.history(target), before);
  assert.deepEqual(readFileSync(backup), beforeBackup);
  const catalog = await request(newApi, fresh, "", "", "GET", undefined, {}, "ordinary");
  const summary = (await catalog.json() as { items: WorkSummary[] }).items.find(row => row.id === target);
  assert.deepEqual([summary?.title, summary?.version, summary?.count], ["合成同名", 3, 2]);
  assert.equal((await request(newApi, fresh, legacy, "", "GET", undefined, {}, "ordinary")).status, 200);

  const blocked = async (response: Response) => {
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "PRIVATE_INTERVAL_RESTORE_REQUIRED" });
  };
  await blocked(await request(newApi, fresh, target));
  await blocked(await request(newApi, fresh, target, "/history"));
  await blocked(await request(newApi, fresh, target, "/receipt", "GET", undefined, proofHeaders));
  await blocked(await request(newApi, fresh, target, "", "PUT", chartBody(changed, 3, "new-library-edit")));
  await blocked(await request(newApi, fresh, target, "", "PUT", chartBody(wire, 0, "first-save")));
  await blocked(await request(newApi, fresh, target, "/recover", "POST", recoverBody(3, "new-library-recover")));
  const unscoped = await request(newApi, fresh, target, "", "GET", undefined, {}, "ordinary");
  assert.deepEqual(await unscoped.json(), { error: "PRIVATE_INTERVAL_CHART_REQUIRED" });
  const stale = await request(newApi, originId, target);
  assert.equal(stale.status, 409);
  assert.deepEqual(await stale.json(), { error: "LIBRARY_CHANGED" });
  // A backend caller also cannot bypass the in-transaction scope by replaying
  // an operation the original library legitimately accepted.
  assert.throws(() => restored!.save({ id: target, ...chartBody(wire, 0, "first-save") }, undefined, undefined, fresh),
    ProtectedIntervalRestoreRequired);
  assert.deepEqual(restored.history(target), before);
  assert.deepEqual(original.history(target), before);
  assert.deepEqual(readFileSync(backup), beforeBackup);
  const still = await request(oldApi, originId, target);
  assert.equal(still.status, 200);
  assert.deepEqual(await still.json(), before[0]);
});
