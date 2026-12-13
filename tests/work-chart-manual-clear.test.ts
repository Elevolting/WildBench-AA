import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { manualClear, readEdits, stageTitle, stageTheme, type ChartEdit }
  from "../src/app/builder/chart-library/theme-recovery";

const src = { library: "workspace-a", id: "chart-a", version: 3, kind: "column" };

function storage(t: TestContext) {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const records = new Map<string, string>();
  const log: string[] = [];
  const local = {
    get length() { return records.size; },
    key: (i: number) => [...records.keys()][i] ?? null,
    getItem(key: string): string | null { log.push("get:" + key); return records.get(key) ?? null; },
    setItem(key: string, raw: string) { records.set(key, raw); },
    removeItem(key: string) { log.push("remove:" + key); records.delete(key); },
  };
  bindLibrary(src.library);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: local });
  t.after(() => {
    bindLibrary();
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const key = (file: ChartEdit) => [...records.keys()].find(k => k.endsWith("." + file.entry.operation.operationId))!;
  return { records, local, log, key };
}

for (const field of ["title", "theme"] as const) {
  test("manual clear binds the cold " + field + " object, not the first row or a same-name sibling", t => {
    const { records, log, key } = storage(t);
    const title = stageTitle(src, "aa", "dark");
    const theme = stageTheme(src, "aa", "dark");
    stageTitle(src, "aa", "dark");
    stageTitle({ ...src, library: "workspace-b" }, "aa", "dark");
    stageTitle({ ...src, id: "chart-b" }, "aa", "dark");
    const file = field === "title" ? title : theme;
    const target = key(file);
    const before = new Map(records);
    assert.equal(before.size, 5);
    const cold = readEdits({ ...src, version: 4 }).files.find(f => f.raw === file.raw)!;
    assert.ok(cold && cold !== file);
    log.length = 0;
    manualClear(cold);
    assert.deepEqual(log, ["get:" + target, "remove:" + target, "get:" + target]);
    before.delete(target);
    assert.deepEqual(records, before);
    assert.throws(() => manualClear(cold));
    assert.throws(() => manualClear(file));
    assert.deepEqual(records, before);
  });
}

test("stale, forged and retargeted objects cannot authorize a different command, field or library", t => {
  const { records, log } = storage(t);
  const file = stageTitle(src, "aa", "dark");
  const peer = stageTheme(src, "aa", "dark");
  const sibling = stageTitle(src, "aa", "warm");
  const before = new Map(records);
  log.length = 0;
  bindLibrary();
  assert.throws(() => manualClear(file));
  bindLibrary("workspace-b");
  assert.throws(() => manualClear(file));
  bindLibrary(src.library);
  assert.throws(() => manualClear({ ...file }));
  delete file.raw;
  assert.throws(() => manualClear(file));
  Object.assign(file, peer);
  assert.throws(() => manualClear(file));
  Object.assign(file, sibling);
  assert.throws(() => manualClear(file));
  assert.deepEqual(log, []);
  assert.deepEqual(records, before);
});

for (const mode of ["changed", "missing", "read-error", "no-op", "remove-error", "late-value"] as const) {
  test("manual clear refuses to claim success: " + mode, t => {
    const { records, local, log, key } = storage(t);
    const file = stageTitle(src, "Same", "First");
    const peer = stageTitle(src, "Same", "Second");
    const name = key(file), untouched = key(peer);
    log.length = 0;
    if (mode === "missing") records.delete(name);
    if (mode === "changed") records.set(name, "replaced");
    if (mode === "read-error") local.getItem = () => { throw new Error("blocked"); };
    if (mode === "no-op") local.removeItem = () => {};
    if (mode === "remove-error") local.removeItem = () => { throw new Error("blocked"); };
    if (mode === "late-value") local.removeItem = k => { records.set(k, "replacement"); };
    const expected = new Map(records);
    if (mode === "late-value") expected.set(name, "replacement");
    assert.throws(() => manualClear(file), /核对/);
    if (mode === "changed" || mode === "missing") assert.deepEqual(log, ["get:" + name]);
    assert.deepEqual(records, expected);
    assert.equal(records.get(untouched), peer.raw);
  });
}

test("a real memory-only edit never reads or clears a matching key, including after a quota failure", t => {
  const { records, local, log } = storage(t);
  const live = stageTheme(src, "warm", "aa");
  local.setItem = () => { throw new Error("quota"); };
  const memory = stageTitle(src, "A", "B");
  assert.ok(memory.issue && memory.raw === undefined);
  const name = "wildbench.chart-title.v1." + src.library + "." + src.id + "." + memory.entry.operation.operationId;
  records.set(name, "late arrival");
  const before = new Map(records);
  log.length = 0;
  assert.throws(() => manualClear({ ...memory }));
  live.issue = memory.issue;
  delete live.raw;
  assert.throws(() => manualClear(live));
  manualClear(memory);
  assert.throws(() => manualClear(memory));
  assert.deepEqual(log, []);
  assert.deepEqual(records, before);
});

test("an actual second intent with a previous operation remains independently clearable", t => {
  const { records } = storage(t);
  const first = stageTitle(src, "A", "B");
  const back = stageTitle(src, "B", "A", first);
  assert.ok(back.entry.operation.previous);
  assert.throws(() => manualClear(first));
  assert.equal(records.size, 1);
  manualClear(back);
  assert.equal(records.size, 0);
});
