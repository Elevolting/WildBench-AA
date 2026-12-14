import { test } from "node:test";
import assert from "node:assert/strict";
import { selectOfflineRows } from "../src/shared/offline-view";

const columns = Object.freeze([
  { id: "quality", label: "同名列", better: "higher" },
  { id: "latency-ms", label: "同名列", better: "lower" },
] as const);
function entry(id: string, provider: string, position: number, rank: number, q: number | null, t: number | null) {
  const row = Object.freeze({ id, name: "同名", provider, values: Object.freeze([q, t]) });
  return Object.freeze({ row, position, rank });
}
const published = Object.freeze([
  entry("A-max", "厂商 A", 1, 1, 75, 120),
  entry("A-low", "厂商 A", 2, 1, 75, 0),
  entry("B-max", "厂商 B", 3, 3, 80, null),
]);
const ids = (entries: readonly ReturnType<typeof entry>[]) => entries.map(e => e.row.id);
const byTime = { columnId: "latency-ms", provider: null };
const byQuality = { columnId: "quality", provider: null };
const clear = { columnId: null, provider: null };

test("offline: 120/0/missing, exact provider, ties and clear keep published identities, ranks and input", () => {
  const before = JSON.stringify(published);
  const time = selectOfflineRows(published, columns, byTime);
  assert.deepEqual(ids(time), ["A-low", "A-max", "B-max"]);
  assert.deepEqual(time.map(e => [e.position, e.rank]), [[2, 1], [1, 1], [3, 3]]);
  assert.deepEqual(ids(selectOfflineRows(published, columns, { ...byTime, provider: "厂商 A" })), ["A-low", "A-max"]);
  const b = selectOfflineRows(published, columns, { ...byTime, provider: "厂商 B" });
  assert.equal(b.length, 1);
  assert.equal(b[0], published[2]);
  assert.equal(b[0].rank, 3);
  assert.deepEqual(ids(selectOfflineRows(time, columns, byQuality)), ["B-max", "A-max", "A-low"]);
  const reset = selectOfflineRows(time, columns, clear);
  assert.notEqual(reset, published);
  assert.deepEqual(reset, published);
  reset.forEach((e, i) => assert.equal(e, published[i]));
  assert.equal(JSON.stringify(published), before);
});

test("offline: missing always last; negative, zero and tied numeric values retain their own meaning", () => {
  const rows = [
    entry("R1", "A", 1, 4, null, null), entry("R2", "A", 2, 3, -1, 0),
    entry("R3", "A", 3, 1, 0, -1), entry("R4", "A", 4, 1, 0, 0),
    entry("R5", "A", 5, 4, null, null),
  ].reverse();
  assert.deepEqual(ids(selectOfflineRows(rows, columns, byQuality)), ["R3", "R4", "R2", "R1", "R5"]);
  assert.deepEqual(ids(selectOfflineRows(rows, columns, byTime)), ["R3", "R2", "R4", "R1", "R5"]);
  assert.deepEqual(ids(selectOfflineRows(rows, columns, clear)), ["R1", "R2", "R3", "R4", "R5"]);
});

test("offline: provider is literal, never an implicit wildcard, trim, case fold or partial match", () => {
  for (const provider of ["厂商", "厂商 a", "厂商 A ", ".*", "", "__proto__"]) {
    assert.deepEqual(selectOfflineRows(published, columns, { ...clear, provider }), []);
  }
  const other = [entry("opaque", "<b>A&B</b>", 1, 1, 0, null)];
  assert.deepEqual(selectOfflineRows(other, columns, { ...clear, provider: "<b>A&B</b>" }), other);
});

test("offline: refuse an absent, duplicate, untyped or nonnumeric selection instead of guessing", () => {
  assert.throws(() => selectOfflineRows(published, columns, { ...clear, columnId: "同名列" }), /唯一指标/);
  assert.throws(() => selectOfflineRows(published, [...columns, columns[1]], byTime), /唯一指标/);
  assert.throws(() => selectOfflineRows(published, [{ id: "quality", better: "" as "lower" }], byQuality), /方向/);
  const missingCell = [{ ...published[0], row: { ...published[0].row, values: [10] } }];
  assert.throws(() => selectOfflineRows(missingCell, columns, byTime), /原值/);
  assert.throws(() => selectOfflineRows([entry("invalid", "A", 1, 1, 0, NaN)], columns, byTime), /原值/);
});
