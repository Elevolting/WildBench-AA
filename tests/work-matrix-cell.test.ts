import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixDraft, type MatrixDraft } from "../src/app/builder/matrix-store";
import { cellRecoveries, stageCell, verifyCell, forgetCell } from "../src/app/builder/studio/_matrix/matrix-cell-recovery";

const source = { id: "work-74", library: "library-23", version: 1 };
function matrix(score: number | null, cost: number | null = 0): MatrixDraft {
  return {
    presetId: "custom-saved", rowIds: ["row-A", "row-B"], columnIds: ["score", "cost"],
    spec: {
      kind: "matrix", title: "Only SQLite knows this title", source: "Local", referenceUrl: "#", description: "T",
      measures: [
        { label: "质量", format: "number", better: "higher", scale: "linear", reversed: false },
        { label: "价格", format: "number", better: "lower", scale: "linear", reversed: true },
      ],
      rows: [
        { name: "NoCopyName", provider: "Local", group: "A", values: [score, cost] },
        { name: "Other", provider: "Local", group: "B", values: [0, null], hidden: true },
      ],
    },
    weights: [2, 1], sortByWeighted: true, completeOnly: false,
    appearance: { ...defaultMatrixAppearance, rowColorOverrides: { "row-0": "#334455" } },
  };
}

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

test("joined matrix: only one scalar, stable axes and exact versions, never full content or assets", t => {
  const data = temporary(t);
  const base = matrix(38.125);
  assert.equal(stageCell({ ...source, version: 0 }, base, matrix(0)), undefined);
  assert.equal(stageCell(source, base, matrix(1, 2)), undefined);
  const before = stageCell(source, base, matrix(null))!;
  assert.equal(data.size, 1);
  assert.ok(before.raw && !/NoCopyName|Only SQLite|#334455|artwork|spec|data:image/.test(before.raw));
  const next = stageCell(source, matrix(null), matrix(0), before)!;
  assert.equal(data.size, 1);
  assert.equal(next.entry.operation.previous?.operationId, before.entry.operation.operationId);
  const remote = readMatrixFile(serializeMatrixDraft(matrix(9, 4.125)));
  const reopened = cellRecoveries({ ...source, version: 3 }, remote);
  assert.equal(reopened.issue, "");
  const [file] = reopened.files;
  assert.deepEqual(file.entry.operation, next.entry.operation);
  assert.deepEqual(file.base.spec.rows[0].values, [38.125, 4.125]);
  assert.deepEqual(file.attempted?.spec.rows[0].values, [null, 4.125]);
  assert.deepEqual(file.draft.spec.rows[0].values, [0, 4.125]);
  assert.deepEqual(file.draft.spec.rows[1].values, [0, null]);
  assert.deepEqual(file.draft.appearance.rowColorOverrides, base.appearance.rowColorOverrides);
  assert.equal(cellRecoveries({ ...source, id: "other" }, remote).files.length, 0);
  assert.equal(cellRecoveries({ ...source, library: "library-24" }, remote).files.length, 0);
  assert.throws(() => verifyCell(before));
  forgetCell(before);
  assert.equal(data.size, 1);
  forgetCell(file);
  assert.equal(data.size, 0);
});

test("joining a renamed row, different direction or reordered axes never retargets a stored cell", t => {
  const data = temporary(t);
  const first = stageCell(source, matrix(10), matrix(15))!;
  const reverted = stageCell(source, matrix(15), matrix(10), first)!;
  assert.equal(reverted.entry.original, reverted.entry.target);
  assert.equal(reverted.entry.attempted, 15);
  for (const change of ["identity", "direction", "row", "column"]) {
    const other = matrix(15);
    if (change === "identity") other.spec.rows[0].name += " changed";
    if (change === "direction") other.spec.measures[0].better = "lower";
    if (change === "row") other.rowIds!.reverse();
    if (change === "column") other.columnIds!.reverse();
    const result = cellRecoveries({ ...source, version: 2 }, other);
    assert.equal(result.files.length, 0);
    assert.equal(result.unmatched.length, 1);
    assert.match(result.issue, /方向/);
  }
  assert.equal(data.size, 1);
  const parallel = stageCell(source, matrix(10), matrix(32))!;
  const k = [...data.keys()][0];
  data.set(k, "bad");
  const intact = cellRecoveries(source, matrix(10));
  assert.match(intact.issue, /损坏/);
  assert.equal(intact.files.length, 1);
  assert.equal(intact.files[0].raw, parallel.raw);
  forgetCell(reverted);
  assert.equal(data.get(k), "bad");
});
