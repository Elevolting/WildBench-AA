import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { copyCenterChart, dismissCenterChart, pendingCenterChart, type CenterChartInput } from "../src/app/builder/studio/center-chart-copy";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute, type Item } from "../src/shared/work-items";

function sample(id = "chart-A", version = 40, title = "同名图 副本"): CenterChartInput {
  const document = JSON.stringify({
    kind: "column", title: "同名图", source: "合成", referenceUrl: "#", description: "对照",
    measures: [{ label: "质量", format: "number", scale: "linear", reversed: false, better: "higher" }],
    rows: [version + 0.25, 0, null].map((v, i) => ({ name: "M" + i, provider: "P", group: "G", values: [v] })),
    libraryAppearance: { theme: "dark", paletteMode: "provider", labelPosition: "auto" },
  });
  const body = { id, kind: "chart" as const, document, extension: "protected" };
  return { item: { id, version, body }, title };
}

function fixture(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), "center-chart-"));
  const db = new WorkStore(folder);
  const app = createServerApp({ version: "test", buildId: "center-chart" }, null, db);
  const library = libraryIdentity(db).id;
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    bindLibrary();
    db.close();
    rmSync(folder, { recursive: true, force: true });
  });
  function seed(id: string, version: number) {
    db.save({ id, operationId: crypto.randomUUID(), baseVersion: version - 1, body: { ...sample(id, version).item.body } });
  }
  for (let n = 1; n <= 40; n++) seed("chart-A", n);
  for (let n = 1; n <= 7; n++) seed("chart-B", n);
  bindLibrary(library);
  const state = { lost: 0, offline: false, directory: false, read: false, missingReceipt: false,
    full: false, busy: false, switchOnList: false, updateOnList: false };
  const writes: string[] = [];
  const applied: string[] = [];
  const values = new Map<string, string>();
  const sibling = "wildbench.chart-copy.v1." + library + ".chart-A";
  values.set(sibling, "untouched");
  function install(key: string, value: unknown) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (prev) Object.defineProperty(globalThis, key, prev);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  install("localStorage", {
    getItem: (k: string) => values.get(k) ?? null,
    setItem(k: string, value: string) {
      if (state.full) throw new Error("quota");
      values.set(k, value);
    },
    removeItem: (k: string) => values.delete(k),
  });
  install("navigator", { locks: {
    request: async (key: string, options: { ifAvailable: boolean }, run: (lock: unknown) => unknown) => {
      assert.ok(options.ifAvailable);
      return run(state.busy ? null : { name: key });
    },
  } });
  const pending = () => pendingCenterChart(library).intent!;
  const path = apiPrefix + itemsRoute;
  globalThis.fetch = async (url, options) => {
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (options?.method === "PUT") {
      const raw = String(options.body);
      const { baseVersion, operationId, body } = JSON.parse(raw);
      assert.equal(baseVersion, 0);
      assert.equal(operationId, pending().operationId);
      assert.equal(body.id, pending().id);
      assert.equal(body.extension, "protected");
      writes.push(raw);
      if (state.offline) throw new Error("not sent");
      const response = await app.request(String(url), options);
      assert.equal(response.status, 200);
      if (state.lost-- > 0) throw new Error("lost");
      return response;
    }
    assert.equal(options?.method ?? "GET", "GET");
    if (String(url).endsWith("/receipt")) {
      assert.equal(headers.get("X-WildBench-Receipt-Kind"), "chart");
      assert.equal(headers.get("X-WildBench-Operation"), pending().operationId);
      if (state.missingReceipt) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
    }
    if (String(url) === path) {
      if (state.directory) return Response.json({ error: "OFFLINE" }, { status: 503 });
      if (state.switchOnList) bindLibrary("other-library");
      if (state.updateOnList) {
        state.updateOnList = false;
        seed(pending().id, 2);
      }
    }
    if (state.read && String(url) === path + "/" + pending()?.id) throw new Error("offline");
    return app.request(String(url), options);
  };
  const apply = (saved: Item) => {
    assert.equal(saved.id, pending().id);
    assert.equal(saved.version, 1);
    assert.deepEqual(db.get(saved.id), saved);
    applied.push(saved.id);
  };
  const run = (input?: CenterChartInput, prior?: ReturnType<typeof pending>) =>
    copyCenterChart(library, prior, input, () => {}, apply);
  return { db, pending, library, state, values, sibling, writes, applied, run, seed };
}

test("Center chart: lost twice, exact title and data, then a deliberate second fork", async t => {
  const { run, state, db, writes, values, sibling, applied } = fixture(t);
  state.lost = 2;
  const first = await run(sample());
  const doc = JSON.parse(first.body.document);
  assert.equal(doc.title, "同名图 副本");
  assert.equal(doc.libraryAppearance.theme, "dark");
  assert.deepEqual(doc.rows.map((row: { values: number[] }) => row.values[0]), [40.25, 0, null]);
  assert.equal(db.history(first.id).length, 1);
  assert.equal(writes.length, 2);
  assert.equal(new Set(writes).size, 1);
  assert.deepEqual([...values], [[sibling, "untouched"]]);
  const second = await run(sample());
  assert.notEqual(first.id, second.id);
  assert.notEqual(JSON.parse(writes[0]).operationId, JSON.parse(writes[2]).operationId);
  assert.deepEqual(applied, [first.id, second.id]);
  assert.equal(db.get("chart-A")?.version, 40);
  assert.equal(db.get("chart-B")?.version, 7);
});

test("Center chart: directory failure after 200, then cold exact lookup without a PUT", async t => {
  const { run, pending, state, writes, applied, db } = fixture(t);
  state.directory = true;
  await assert.rejects(run(sample("chart-A", 40, "自定名称")), /OFFLINE/);
  const first = pending();
  assert.ok(first);
  assert.doesNotMatch(JSON.stringify(first), /自定|同名|合成|protected|dark/);
  assert.equal(applied.length, 0);
  state.directory = false;
  await assert.rejects(run(sample(), first), /不同/);
  assert.equal(JSON.parse((await run(undefined, first)).body.document).title, "自定名称");
  assert.equal(pending(), undefined);
  assert.equal(db.history(first.id).length, 1);
  assert.equal(writes.length, 1);
});

test("Center chart: no delivery, only exact explicit retry can write, even with same names", async t => {
  const { run, state, writes, pending, db } = fixture(t);
  state.offline = true;
  await assert.rejects(run(sample()), /未查到/);
  state.offline = false;
  const first = pending();
  await assert.rejects(run(undefined, first), /未查到/);
  await assert.rejects(run(sample("chart-B", 7), first), /不同/);
  await assert.rejects(run(sample("chart-A", 40, "换标题"), first), /不同/);
  assert.equal(db.get(first.id), null);
  assert.equal(writes.length, 2);
  assert.equal((await run(sample(), first)).id, first.id);
  assert.equal(writes.length, 3);
  assert.equal(new Set(writes).size, 1);
  assert.equal(db.history(first.id).length, 1);
});

test("Center chart: changed or trashed source after no delivery cannot be resubmitted", async t => {
  const { run, pending, state, writes, seed, db } = fixture(t);
  state.offline = true;
  await assert.rejects(run(sample()));
  state.offline = false;
  const first = pending();
  seed("chart-A", 41);
  await assert.rejects(run(sample(), first), /原图/);
  db.trash("chart-A", 41, true);
  await assert.rejects(run(sample(), first));
  assert.equal(db.get(first.id), null);
  assert.equal(writes.length, 2);
});

test("Center chart: failed proof, wrong library, peer update during adoption, trash: no fallback or replay", async t => {
  const { run, pending, state, writes, library, applied, db } = fixture(t);
  state.lost = 2;
  state.read = true;
  await assert.rejects(run(sample()));
  const first = pending();
  state.read = false;
  assert.equal(first.id, db.get(first.id)?.id);
  state.missingReceipt = true;
  await assert.rejects(run(sample(), first), /回收站/);
  state.missingReceipt = false;
  state.switchOnList = true;
  await assert.rejects(run(undefined, first), /工作库/);
  assert.equal(pendingCenterChart("other-library").intent, undefined);
  state.switchOnList = false;
  bindLibrary(library);
  state.updateOnList = true;
  await assert.rejects(run(undefined, first), /回收站/);
  assert.equal(db.get(first.id)?.version, 2);
  db.trash(first.id, 2, true);
  await assert.rejects(run(sample(), first), /回收站/);
  assert.deepEqual(pending(), first);
  assert.equal(applied.length, 0);
  assert.equal(writes.length, 2);
  assert.equal(db.get("chart-B")?.version, 7);
});

test("Center chart: storage and lock failures block, stale dismissal cannot clear a replacement", async t => {
  const { run, pending, state, writes, library, values, sibling } = fixture(t);
  state.full = true;
  await assert.rejects(run(sample()), /存储/);
  state.full = false;
  state.busy = true;
  await assert.rejects(run(sample()), /工作库/);
  state.busy = false;
  assert.equal(writes.length, 0);
  state.directory = true;
  await assert.rejects(run(sample()));
  const first = pending();
  await dismissCenterChart(library, first, () => {});
  assert.deepEqual([...values], [[sibling, "untouched"]]);
  await assert.rejects(run(sample()));
  const next = pending();
  assert.notEqual(next.id, first.id);
  await assert.rejects(dismissCenterChart(library, first, () => {}), /工作库/);
  assert.deepEqual(pending(), next);
  assert.equal(writes.length, 2);
});
