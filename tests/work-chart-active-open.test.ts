import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { joinedCharts } from "../src/app/builder/chart-library/joined-charts";
import { bindLibrary } from "../src/app/builder/work-session-headers";

const directory = "/api/v1/work-items";
const library = "fixture-light";
const a = "chart-a", b = "chart-b";
const row = (id: string, version: number) => ({ id, kind: "chart", title: "同名", version, trashed: false });
const list = (version: number) => Response.json({ items: [row(b, 7), row(a, version)] });
function detail(id: string, version: number) {
  const document = JSON.stringify({
    kind: "column", title: "同名", source: "合成", referenceUrl: "#", description: "对照",
    measures: ["质量", "成本"].map((label, i) => ({
      label, format: "number", scale: "linear", reversed: false, better: i ? "lower" : "higher",
    })),
    rows: [[0, null], [id === a ? 40.5 : 70.5, 0]].map((values, i) => ({ name: "M" + i, provider: "P", group: "G", values })),
  });
  return { id, version, body: { id, kind: "chart", document } };
}

async function fixture(t: TestContext) {
  const saved = globalThis.fetch;
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { length: 0 } });
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  bindLibrary(library);
  t.after(() => {
    globalThis.fetch = saved;
    bindLibrary();
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else Reflect.deleteProperty(globalThis, "localStorage");
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const shown: string[] = [];
  const store = joinedCharts(card => shown.push(card.id), () => {});
  async function open(id: string | undefined, ...replies: Response[]) {
    const requests: string[] = [];
    const count = replies.length;
    globalThis.fetch = async (url, options) => {
      requests.push(options?.method + " " + url);
      assert.equal(new Headers(options?.headers).get("X-WildBench-Library"), library);
      return replies.shift()!;
    };
    store.refresh(id);
    await Promise.all(store.pending());
    assert.equal(replies.length, 0);
    assert.deepEqual(requests, ["GET " + directory, "GET " + directory + "/" + id, "GET " + directory].slice(0, count));
    return store.read();
  }
  await open(undefined, list(40));
  assert.deepEqual(shown, []);
  const original = await open(b, list(40), Response.json(detail(b, 7)), list(40));
  assert.deepEqual(shown, [b]);
  return { shown, open, original, store };
}

test("chart open: recycling between reads never adopts the old or the archived body; fresh selection can open the restored version", async t => {
  const { open, shown, original } = await fixture(t);
  const removed = () => Response.json({ items: [row(b, 7), { ...row(a, 41), trashed: true }] });
  for (const state of [
    await open(a, removed()),
    await open(a, list(40), Response.json(detail(a, 41)), removed()),
    await open(a, list(40), Response.json(detail(a, 40)), removed()),
    await open(a, list(40), Response.json(detail(a, 40)), list(42)),
  ]) {
    assert.equal(state.status, "conflict");
    assert.equal(state.base, original.base);
    assert.equal(state.edits, original.edits);
    assert.equal(state.rows, original.rows);
  }
  assert.deepEqual(shown, [b]);
  const restored = await open(a, list(42), Response.json(detail(a, 42)), list(42));
  assert.deepEqual(restored.base, detail(a, 42));
  assert.deepEqual(original.rows.map(row => row.id), [b, a]);
  assert.deepEqual(restored.rows.map(row => row.id), [b, a]);
  assert.deepEqual(shown, [b, a]);
});

test("chart open: version, duplicate, kind and identity mismatches and unavailable confirmation preserve the previous card", async t => {
  const { open, shown, original } = await fixture(t);
  const body = detail(a, 40);
  const duplicate = () => Response.json({ items: [row(a, 40), { ...row(a, 40), kind: "asset" }] });
  for (const state of [
    await open(a, duplicate()),
    await open(a, list(40), Response.json(body), duplicate()),
    await open(a, list(40), Response.json(body), list(41)),
    await open(a, list(40), Response.json(detail(a, 41)), list(40)),
    await open(a, list(40), Response.json({ ...body, body: { ...body.body, id: b } }), list(40)),
    await open(a, list(40), Response.json({ ...body, body: { ...body.body, kind: "matrix" } }), list(40)),
  ]) {
    assert.equal(state.status, "conflict");
    assert.equal(state.base, original.base);
  }
  const unavailable = await open(a, list(40), Response.json(body), Response.json({}, { status: 503 }));
  assert.equal(unavailable.status, "failed");
  assert.equal(unavailable.base, original.base);
  assert.deepEqual(shown, [b]);
});

for (const moves of [["other"], ["other", library]]) test("chart detail stops on " + moves.join(" -> "), async t => {
  const { store, shown, original } = await fixture(t);
  const calls: string[] = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (String(url) === directory) return list(40);
    for (const next of moves) bindLibrary(next);
    return Response.json(detail(a, 40));
  };
  store.refresh(a);
  await Promise.all(store.pending());
  assert.deepEqual(calls, [directory, directory + "/" + a]);
  assert.equal(store.read().status, "conflict");
  assert.equal(store.read().base, original.base);
  assert.deepEqual(shown, [b]);
});
