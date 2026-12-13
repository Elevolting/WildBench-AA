import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { applyValue, forgetEdit, readEdits, readThemes, readTitles, sameExceptTitle,
  stageTheme, stageTitle, verifyEdit, withTitle } from "../src/app/builder/chart-library/theme-recovery";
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

test("joined titles: existing ID, exact kind, earlier attempt and current target only, theme v1 isolated", t => {
  const records = temporary(t);
  const theme = stageTheme(source, "aa", "dark");
  const title = stageTitle(source, "aa", "dark");
  assert.equal(records.size, 2);
  assert.equal(JSON.parse(JSON.parse(theme.raw!)[1]).field, undefined);
  assert.equal(JSON.parse(JSON.parse(title.raw!)[1]).field, "title");
  assert.equal(readThemes(source).files.length, 1);
  assert.equal(readTitles(source).files.length, 1);
  assert.equal(readEdits(source).files.length, 2);
  assert.throws(() => stageTitle(source, "aa", "dark", theme));
  assert.throws(() => stageTheme(source, "aa", "dark", title));
  const cold = readTitles({ ...source, version: 2 }).files[0];
  assert.equal(cold.raw, title.raw);
  assert.equal(stageTitle(source, "aa", "dark", cold), cold);
  const revert = stageTitle({ ...source, version: 2 }, "dark", "aa", cold);
  assert.equal(revert.entry.operation.previous?.operationId, title.entry.operation.operationId);
  assert.equal(revert.entry.operation.previous?.baseVersion, 1);
  assert.equal(revert.entry.operation.baseVersion, 2);
  assert.equal(revert.entry.attempted, "dark");
  assert.equal(revert.entry.original, revert.entry.target);
  assert.throws(() => verifyEdit(title));
  assert.equal(readTitles(source).files.length, 0);
  assert.equal(readTitles({ ...source, version: 2, kind: "box" }).files.length, 0);
  assert.equal(readTitles({ ...source, version: 2, id: "other" }).files.length, 0);
  assert.equal(readTitles({ ...source, version: 2, library: "other" }).files.length, 0);
  forgetEdit(revert);
  assert.equal(records.size, 1);
  assert.equal(readThemes(source).files[0].raw, theme.raw);
});

test("joined titles: reject mixed drafts, preserve values, presentation, title length and storage limits", t => {
  temporary(t);
  const before = readChartDocument(JSON.stringify({
    kind: "column", title: "Initial", description: "NoCopy", source: "Local", referenceUrl: "#",
    measures: [{ label: "Score", format: "number", scale: "linear", better: "higher", reversed: false }],
    rows: [
      { name: "Other", provider: "Local", group: "A", values: [0] },
      { name: "Test", provider: "Local", group: "B", values: [null] },
    ],
    libraryAppearance: { theme: "academic", paletteMode: "distinct", labelPosition: "top" },
  }));
  const value = "晨".repeat(100);
  const title = stageTitle(source, before.spec.title, value);
  assert.ok(title.raw && !/NoCopy|rows|measures|image|academic|libraryAppearance|Other/.test(title.raw));
  const next = applyValue(before, title, value);
  assert.ok(sameExceptTitle(before, next));
  assert.deepEqual(withTitle(next, before.spec.title), before);
  assert.equal(JSON.parse(serializeChartDocument(next)).title, value);
  assert.ok(!sameExceptTitle(before, { ...next, spec: { ...next.spec, source: "New" } }));
  assert.ok(!sameExceptTitle(before, { ...next, appearance: { ...next.appearance, theme: "warm" } }));
  for (const invalid of ["", "  ", " leading", value + "."]) assert.throws(() => stageTitle(source, "Initial", invalid));
});
