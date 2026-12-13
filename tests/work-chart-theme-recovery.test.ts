import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { forgetTheme, readThemes, stageTheme, verifyTheme, withTheme } from "../src/app/builder/chart-library/theme-recovery";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";

const source = { id: "custom-7", library: "lab-3", version: 1, kind: "column" };

function temporary(t: TestContext) {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const data = new Map<string, string>();
  const storage = {
    get length() { return data.size; },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, text: string) => { data.set(key, text); },
    removeItem: (key: string) => { data.delete(key); },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  return data;
}

test("joined chart: persist only theme scalars and the original operation; stale or wrong identity never retargets", t => {
  const data = temporary(t);
  const first = stageTheme(source, "aa", "dark");
  assert.ok(first.raw && first.raw.length < 512 && !/spec|appearance|title|rows|paletteMode|data:image/.test(first.raw));
  assert.equal(data.size, 1);
  const back = stageTheme(source, "dark", "aa", first);
  assert.equal(data.size, 1);
  assert.throws(() => verifyTheme(first));
  const [pending] = readThemes({ ...source, version: 2 }).files;
  assert.equal(pending.entry.original, "aa");
  assert.equal(pending.entry.target, "aa");
  assert.equal(pending.entry.attempted, "dark");
  assert.equal(pending.entry.operation.previous?.operationId, first.entry.operation.operationId);
  assert.equal(pending.entry.operation.operationId, back.entry.operation.operationId);
  for (const other of [{ library: "lab-9" }, { id: "custom-8" }, { kind: "group" }, { version: 0 }]) {
    assert.equal(readThemes({ ...source, ...other }).files.length, 0);
  }
  const parallel = stageTheme(source, "aa", "warm");
  const k = [...data.keys()][0];
  data.set(k, "bad");
  const intact = readThemes(source);
  assert.ok(intact.issue);
  assert.equal(intact.files.length, 1);
  assert.equal(intact.files[0].raw, parallel.raw);
  assert.throws(() => forgetTheme(back));
  forgetTheme(parallel);
  assert.equal(data.get(k), "bad");
});

test("chart preview: omitted default AA is equivalent; only the theme changes, not peer palette, zero or missing", () => {
  const doc = {
    kind: "column", title: "Chart", description: "Local", source: "Test", referenceUrl: "#",
    measures: [
      { label: "Score", format: "number", scale: "linear", better: "higher", reversed: false },
      { label: "Cost", format: "usd", scale: "linear", better: "lower", reversed: false },
    ],
    rows: [
      { name: "Chart A", provider: "One", group: "X", values: [0, 0.2] },
      { name: "Chart B", provider: "Two", group: "X", values: [67, null] },
    ],
  };
  const base = readChartDocument(JSON.stringify(doc));
  const dark = withTheme(base, "dark");
  assert.deepEqual(JSON.parse(serializeChartDocument(withTheme(dark, "aa"))), doc);
  const peer = readChartDocument(JSON.stringify({ ...doc, libraryAppearance: { ...base.appearance, paletteMode: "distinct" } }));
  const preview = readChartDocument(serializeChartDocument(withTheme(peer, "academic")));
  assert.equal(preview.appearance.paletteMode, "distinct");
  assert.equal(preview.appearance.theme, "academic");
  assert.deepEqual(preview.spec, base.spec);
});
