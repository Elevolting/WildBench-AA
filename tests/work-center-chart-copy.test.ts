import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { copyCenterChart, dismissCenterChart, pendingCenterChart, type CenterChartInput,
  commitChartCreate, dismissChartCreate, pendingChartCreate, type ChartCreateInput } from "../src/app/builder/studio/center-chart-copy";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { apiPrefix } from "../src/shared/import-api";
import { legacyFixtures } from "../src/shared/work-fixtures";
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

function chartInput(action: "create" | "import", title = "同名图"): ChartCreateInput {
  const { item: { id, version, body } } = sample("chart-B", 42);
  const doc = JSON.parse(action === "create" ? JSON.parse(legacyFixtures()[3].raw).document : body.document);
  doc.title = title;
  const source = action === "create" ? "" : id;
  return { action, source, version: source ? version : 0, body: { ...body, id: source, document: JSON.stringify(doc) } };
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
  const creating = () => pendingChartCreate(library).intent!;
  let current = pending;
  const path = apiPrefix + itemsRoute;
  globalThis.fetch = async (url, options) => {
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (options?.method === "PUT") {
      const raw = String(options.body);
      const { baseVersion, operationId, body } = JSON.parse(raw);
      assert.equal(baseVersion, 0);
      assert.equal(operationId, current().operationId);
      assert.equal(body.id, current().id);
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
      assert.equal(headers.get("X-WildBench-Operation"), current().operationId);
      if (state.missingReceipt) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
    }
    if (String(url) === path) {
      if (state.directory) return Response.json({ error: "OFFLINE" }, { status: 503 });
      if (state.switchOnList) bindLibrary("other-library");
      if (state.updateOnList) {
        state.updateOnList = false;
        seed(current().id, 2);
      }
    }
    if (state.read && String(url) === path + "/" + current()?.id) throw new Error("offline");
    return app.request(String(url), options);
  };
  const apply = (saved: Item) => {
    assert.equal(saved.id, current().id);
    assert.equal(saved.version, 1);
    assert.deepEqual(db.get(saved.id), saved);
    applied.push(saved.id);
  };
  function run(input?: CenterChartInput, prior?: ReturnType<typeof pending>) {
    current = pending;
    return copyCenterChart(library, prior, input, () => {}, apply);
  }
  function create(input?: ChartCreateInput, prior?: ReturnType<typeof creating>) {
    current = creating;
    return commitChartCreate(library, prior, input, () => {}, apply);
  }
  return { db, pending, creating, library, state, values, sibling, writes, applied, run, create, seed };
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

for (const action of ["create", "import"] as const) {
  test(`Center chart ${action}: two lost receipts create one v1; deliberate next action is independent`, async t => {
    const { create, db, state, writes, applied, values, sibling } = fixture(t);
    state.lost = 2;
    const input = chartInput(action, "图 甲");
    const first = await create(input);
    const doc = JSON.parse(first.body.document);
    assert.equal(doc.title, "图 甲");
    assert.equal(doc.libraryAppearance.theme, action === "create" ? "warm" : "dark");
    assert.deepEqual(doc.rows.map((row: { values: number[] }) => row.values[0]),
      action === "create" ? [50, 75] : [42.25, 0, null]);
    assert.equal(db.history(first.id).length, 1);
    assert.equal(writes.length, 2);
    assert.equal(new Set(writes).size, 1);
    assert.deepEqual([...values], [[sibling, "untouched"]]);
    const second = await create(input);
    assert.notEqual(first.id, second.id);
    assert.notEqual(JSON.parse(writes[0]).operationId, JSON.parse(writes[2]).operationId);
    assert.deepEqual(applied, [first.id, second.id]);
    assert.equal(db.get("chart-B")?.version, 7);
  });

  test(`Center chart ${action}: no delivery, cold read and wrong retries do not write; exact retry uses same bytes`, async t => {
    const { create, creating, state, db, writes, applied } = fixture(t);
    state.offline = true;
    const input = chartInput(action);
    await assert.rejects(create(input), /未查到/);
    state.offline = false;
    const first = creating();
    assert.equal(first.action, action);
    assert.equal(Object.keys(first).length, 7);
    assert.doesNotMatch(JSON.stringify(first), /同名图|合成|protected|document|warm|dark/);
    await assert.rejects(create(undefined, first), /未查到/);
    await assert.rejects(create(chartInput(action === "create" ? "import" : "create"), first), /不同/);
    await assert.rejects(create(chartInput(action, "其他标题"), first), /不同/);
    const body = { ...input.body, extension: "changed" };
    await assert.rejects(create({ ...input, body }, first), /不同/);
    await assert.rejects(create({ ...input, version: input.version + 1 }, first), /不同/);
    assert.equal(db.get(first.id), null);
    assert.equal(writes.length, 2);
    const saved = await create(input, first);
    assert.equal(saved.id, first.id);
    assert.equal(db.history(first.id).length, 1);
    assert.equal(writes.length, 3);
    assert.equal(new Set(writes).size, 1);
    assert.deepEqual(applied, [first.id]);
    assert.equal(db.get("chart-B")?.version, 7);
  });
}

test("Center chart: template/import directory 503 cannot steal the original six-field copy receipt", async t => {
  const { run, pending, create, creating, library, state, values, db, writes, applied } = fixture(t);
  const key = "wildbench.center-chart-copy.v1." + library;
  state.directory = true;
  await assert.rejects(run(sample()), /OFFLINE/);
  const copy = pending();
  const original = values.get(key);
  const { source, version, id, operationId } = copy;
  const payload = JSON.stringify([library, source, version, id, operationId, db.get(id)!.body]);
  const digest = createHash("sha256").update(payload).digest("hex");
  assert.equal(original, JSON.stringify({ library, source, version, id, operationId, digest }));
  for (const action of ["create", "import"] as const) {
    state.directory = true;
    await assert.rejects(create(chartInput(action)), /OFFLINE/);
    const marker = creating();
    assert.equal(values.get(key), original);
    assert.equal(marker.action, action);
    assert.notEqual(marker.id, id);
    assert.deepEqual(pending(), copy);
    state.directory = false;
    assert.equal((await create(undefined, marker)).id, marker.id);
    assert.equal(creating(), undefined);
    assert.equal(values.get(key), original);
  }
  assert.equal((await run(undefined, copy)).id, copy.id);
  assert.equal(applied.length, 3);
  assert.equal(writes.length, 3);
  assert.equal(db.get("chart-A")?.version, 40);
  assert.equal(db.get("chart-B")?.version, 7);
});

test("Center chart: another token on the exact same v1 cannot authorize import recovery", async t => {
  const { create, creating, state, db, writes, applied } = fixture(t);
  state.offline = true;
  const input = chartInput("import");
  await assert.rejects(create(input));
  state.offline = false;
  const first = creating();
  db.save({ ...JSON.parse(writes[0]), id: first.id, operationId: crypto.randomUUID() });
  await assert.rejects(create(input, first), /不符/);
  assert.deepEqual(creating(), first);
  assert.equal(db.get(first.id)?.version, 1);
  assert.equal(writes.length, 2);
  assert.equal(applied.length, 0);
});

test("Center chart: late list in another library, peer advance and stale dismissal never replay or cross markers", async t => {
  const { create, creating, library, state, db, writes, applied, values } = fixture(t);
  const input = chartInput("import");
  state.switchOnList = true;
  await assert.rejects(create(input), /工作库/);
  assert.equal(pendingChartCreate("other-library").intent, undefined);
  assert.equal(pendingChartCreate(library).intent, undefined);
  state.switchOnList = false;
  bindLibrary(library);
  const first = creating();
  state.updateOnList = true;
  await assert.rejects(create(undefined, first), /回收站/);
  assert.equal(db.get(first.id)?.version, 2);
  db.trash(first.id, 2, true);
  await assert.rejects(create(input, first), /回收站/);
  assert.equal(applied.length, 0);
  assert.equal(writes.length, 1);
  await dismissChartCreate(library, first, () => {});
  state.directory = true;
  await assert.rejects(create(chartInput("create")), /OFFLINE/);
  const next = creating();
  await assert.rejects(dismissChartCreate(library, first, () => {}), /工作库/);
  assert.deepEqual(creating(), next);
  assert.equal(writes.length, 2);
  values.set("wildbench.center-chart-create.v1." + library, JSON.stringify({ ...next, action: "copy" }));
  assert.match(pendingChartCreate(library).issue, /存储/);
  await assert.rejects(create(input), /存储/);
  assert.equal(writes.length, 2);
});
