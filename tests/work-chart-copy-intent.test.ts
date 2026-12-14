import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chartCopy, dismissCopy, pendingCopies, type CopyIntent } from "../src/app/builder/chart-library/chart-copy-intent";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import type { Item } from "../src/shared/work-items";

const library = "fixture-chart-copy";
const input = { source: "chart-a", version: 40, document: JSON.stringify({
  kind: "column", title: "同名合成图", source: "合成", referenceUrl: "#", description: "对照",
  measures: ["质量", "成本"].map((label, i) => ({
    label, format: "number", scale: "linear", reversed: false, better: i ? "lower" : "higher",
  })),
  rows: [[0, null], [40.5, 0]].map((values, i) => ({ name: "M" + i, provider: "P", group: "G", values })),
}) };

function fixture(t: TestContext) {
  const original = globalThis.fetch;
  const values = new Map<string, string>();
  const writes: string[] = [];
  const state = {
    lost: 0, blocked: false, rejected: false, readFailure: false, noStorage: false, locked: false,
    accepted: 1 as number | null, active: true, sourceVersion: 40,
    item: undefined as Item | undefined,
  };
  function install(name: string, value: unknown) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  install("localStorage", {
    get length() { return values.size; },
    key: (n: number) => [...values.keys()][n],
    getItem: (k: string) => values.get(k) ?? null,
    setItem(k: string, raw: string) {
      if (state.noStorage) throw new Error("quota");
      values.set(k, raw);
    },
    removeItem: (k: string) => values.delete(k),
  });
  install("navigator", { locks: {
    request: async (key: string, options: { ifAvailable: boolean }, run: (lock: unknown) => unknown) => {
      assert.ok(options.ifAvailable);
      return run(state.locked ? null : { name: key });
    },
  } });
  bindLibrary(library);
  t.after(() => { bindLibrary(); globalThis.fetch = original; });
  const pending = () => pendingCopies(library).files[0];
  globalThis.fetch = async (url, options) => {
    const item = pending();
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    const endpoint = "/api/v1/work-items/";
    if (String(url).endsWith("/metadata")) {
      assert.equal(url, endpoint + input.source + "/metadata");
      return Response.json({ id: input.source, kind: "chart", version: state.sourceVersion });
    }
    if (String(url).endsWith("/receipt")) {
      assert.equal(url, endpoint + item.id + "/receipt");
      assert.equal(headers.get("X-WildBench-Operation"), item.operationId);
      assert.equal(headers.get("X-WildBench-Receipt-Kind"), "chart");
      return state.active ? Response.json({ version: state.item?.version, acceptedVersion: state.accepted }) :
        Response.json({ error: "NOT_FOUND" }, { status: 404 });
    }
    assert.equal(url, endpoint + item.id);
    if (options?.method === "PUT") {
      const raw = String(options.body);
      const { body, baseVersion, operationId } = JSON.parse(raw);
      assert.equal(body.id, item.id);
      assert.equal(operationId, item.operationId);
      assert.equal(baseVersion, 0);
      writes.push(raw);
      if (state.blocked) throw new Error("offline");
      const replayed = state.item?.id === item.id;
      state.item = { id: item.id, version: 1, body };
      if (state.lost-- > 0) throw new Error("ack");
      return Response.json({ snapshot: state.item, replayed });
    }
    if (state.readFailure) throw new Error("offline");
    if (state.rejected) return Response.json({ error: "UNKNOWN" }, { status: 404 });
    return state.item ? Response.json(state.item) : Response.json({ error: "NOT_FOUND" }, { status: 404 });
  };
  const fork = (prior?: CopyIntent, body = input) => chartCopy(library, prior, body, () => {}, () => {});
  const inspect = (prior: CopyIntent) => chartCopy(library, prior, undefined, () => {}, () => {});
  return { state, values, writes, pending, fork, inspect };
}

for (const lost of [0, 1, 2]) test("chart fork: " + lost + " lost acknowledgements, then a deliberate new fork", async t => {
  const { state, writes, values, fork } = fixture(t);
  state.lost = lost;
  const first = await fork();
  assert.equal(writes.length, lost ? 2 : 1);
  assert.equal(new Set(writes).size, 1);
  assert.equal(first.version, 1);
  assert.equal(values.size, 0);
  const second = await fork(undefined, { ...input, source: first.id, version: first.version });
  assert.notEqual(second.id, first.id);
  assert.notEqual(JSON.parse(writes.at(-1)!).operationId, JSON.parse(writes[0]).operationId);
  assert.equal(values.size, 0);
});

test("chart fork: both replies and readback lost, exact cold check only, no content stored", async t => {
  const { state, writes, pending, values, fork, inspect } = fixture(t);
  state.lost = 2;
  state.readFailure = true;
  await assert.rejects(fork(), /核实副本/);
  const old = pending();
  assert.equal(old.id, state.item?.id);
  assert.deepEqual(Object.keys(old).sort(), ["digest", "id", "library", "operationId", "source", "version"]);
  assert.ok(![...values.values()][0].includes("同名合成图"));
  state.readFailure = false;
  bindLibrary("other-library");
  assert.equal(pendingCopies("other-library").files.length, 0);
  await assert.rejects(inspect(old), /工作库/);
  bindLibrary(library);
  assert.equal((await inspect(pending())).id, old.id);
  assert.equal(values.size, 0);
  await assert.rejects(fork(old), /变更/);
  assert.equal(writes.length, 2);
});

test("chart fork: no write reached store, only exact explicit retry reuses the first request", async t => {
  const { state, writes, pending, fork, inspect } = fixture(t);
  state.blocked = true;
  await assert.rejects(fork(), /未查到副本/);
  const old = pending();
  state.blocked = false;
  await assert.rejects(inspect(old), /未查到副本/);
  await assert.rejects(fork(old, { ...input, document: input.document.replace("40.5", "41") }), /不同/);
  state.rejected = true;
  await assert.rejects(fork(old), /核实副本/);
  state.rejected = false;
  state.sourceVersion++;
  await assert.rejects(fork(old), /原图已变化/);
  state.sourceVersion--;
  assert.equal(writes.length, 2);
  assert.equal((await fork(old)).id, old.id);
  assert.equal(writes.length, 3);
  assert.equal(new Set(writes).size, 1);
});

test("chart fork: reject inactive, unrelated, changed or newer copy without resubmission", async t => {
  const { state, writes, pending, fork } = fixture(t);
  state.active = false;
  await assert.rejects(fork(), /回收站/);
  const old = pending();
  state.active = true;
  state.accepted = null;
  await assert.rejects(fork(old), /回收站/);
  state.accepted = 1;
  state.item!.version = 2;
  await assert.rejects(fork(old), /回收站/);
  state.item!.version = 1;
  state.item!.body.document += " ";
  await assert.rejects(fork(old), /回收站/);
  assert.equal(writes.length, 1);
  assert.deepEqual(pending(), old);
});

test("chart fork: inaccessible storage, busy lock or corrupt intent fails before PUT", async t => {
  const { state, writes, values, fork } = fixture(t);
  state.noStorage = true;
  await assert.rejects(fork(), /存储/);
  state.noStorage = false;
  state.locked = true;
  await assert.rejects(fork(), /变更/);
  state.locked = false;
  values.set("wildbench.chart-copy.v1." + library + "." + input.source, "{}");
  await assert.rejects(fork(), /存储/);
  assert.equal(values.size, 1);
  assert.equal(writes.length, 0);
});

test("chart fork: explicit dismissal is read-only and cannot remove a new intent", async t => {
  const { state, pending, fork, values, writes } = fixture(t);
  state.active = false;
  await assert.rejects(fork(), /回收站/);
  const first = pending();
  await dismissCopy(library, first, () => {});
  assert.equal(values.size, 0);
  assert.equal(writes.length, 1);
  await assert.rejects(fork(), /回收站/);
  const second = pending();
  assert.notEqual(first.id, second.id);
  await assert.rejects(dismissCopy(library, first, () => {}), /变更/);
  assert.deepEqual(pending(), second);
  assert.equal(writes.length, 2);
});
