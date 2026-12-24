import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { defaultMatrixAppearance, serializeMatrixDraft, type MatrixDraft } from "../src/shared/matrix-document";
import { compareMatrixPublications, rankPublishedRows } from "../src/shared/matrix-publication-diff";
import { publishMatrixDocument, type PublicationRecord } from "../src/shared/matrix-publication-snapshot";

type Input = [id: string, quality: number | null, time: number | null, label: string];
const a: Input = ["A", 90, 100, "API A · max"];
const b: Input = ["B", 80, 80, "API A · low"];
const c: Input = ["C", 70, 120, "API B · max"];
const d: Input = ["D", 60, 120, "API B · low"];

function release(version: number, rows: Input[], edit?: (draft: MatrixDraft) => void): PublicationRecord {
  const quality = { label: "质量", format: "number", unit: "分", better: "higher", scale: "linear", reversed: false } as const;
  const time = { ...quality, label: "耗时", unit: "ms", better: "lower" } as const;
  const draft: MatrixDraft = {
    presetId: "custom", sortByWeighted: true, appearance: { ...defaultMatrixAppearance },
    columnIds: ["quality", "time"], rowIds: rows.map(row => row[0]), weights: [50, 50],
    spec: { kind: "matrix", title: "版次对照", source: "private-source", description: "private", referenceUrl: "#",
      measures: [quality, time],
      rows: rows.map(([, q, t, provider]) => ({ name: "同名", provider, values: [q, t], group: "private" })) },
  };
  edit?.(draft);
  const snapshot = publishMatrixDocument(serializeMatrixDraft(draft));
  return { library: "test", id: "sample", version, publishedAt: "2026-01-01T00:00:00.000Z",
    digest: createHash("sha256").update(JSON.stringify(snapshot)).digest("hex"), snapshot };
}

test("a tie reorder affects display order only; changed range is not a new measurement", () => {
  const original = release(17, [a, b, c]);
  const tied = release(18, [b, a, c]);
  const baseline = JSON.stringify([original, tied]);
  const diff = compareMatrixPublications(original, tied);
  assert.deepEqual(diff.rows.map(r => [r.rowId, r.beforePosition, r.afterPosition, r.afterRank, r.rankDelta, r.scoreDelta]),
    [["B", 2, 1, 1, 0, 0], ["A", 1, 2, 1, 0, 0], ["C", 3, 3, 3, 0, 0]]);
  assert.deepEqual(diff.warnings, []);
  assert.equal(JSON.stringify([original, tied]), baseline);
  const extended = release(18, [a, b, c, d]);
  const result = compareMatrixPublications(original, extended);
  assert.equal(result.rangesChanged, true);
  assert.equal(result.methodChanged, false);
  assert.equal(result.rosterChanged, true);
  assert.deepEqual(result.rows.map(r => [r.rowId, r.rankDelta, r.scoreDelta]),
    [["B", 0, null], ["A", -1, null], ["C", 0, null], ["D", null, null]]);
  assert.equal(result.rows[0].before?.weightedScore, 75);
  assert.ok(Math.abs((result.rows[0].after?.weightedScore ?? 0) - 250 / 3) < 1e-10);
  assert.match(result.rows[0].reason!, /原值未变/);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test("two same-name endpoints, one entry and one missing tier: no substitution, both directions", () => {
  const old = release(17, [a, b, c, ["anchor", 0, null, "base"]]);
  const now = release(18, [d, c, ["A", 80, 80, a[3]], ["anchor", 0, null, "base"]]);
  const forward = compareMatrixPublications(old, now);
  const reverse = compareMatrixPublications(now, old);
  assert.deepEqual(forward.rows.map(r => r.rowId), [...now.snapshot.rows.map(r => r.id), "B"]);
  assert.deepEqual(reverse.rows.map(r => r.rowId), [...old.snapshot.rows.map(r => r.id), "D"]);
  const exit = forward.rows.at(-1)!;
  assert.deepEqual([exit.kind, exit.before?.provider, exit.after, exit.rankDelta, exit.scoreDelta],
    ["exited", b[3], null, null, null]);
  assert.match(exit.reason!, /未上榜/);
  assert.deepEqual(forward.rows.find(r => r.rowId === "anchor")?.after?.values, [0, null]);
  for (const row of forward.rows) {
    const opposite = reverse.rows.find(r => r.rowId === row.rowId)!;
    assert.equal(row.beforeRank, opposite.afterRank);
    if (row.kind === "both") {
      assert.equal(row.rankDelta! + opposite.rankDelta!, 0);
      if (row.scoreDelta !== null) assert.equal(row.scoreDelta + opposite.scoreDelta!, 0);
    } else {
      assert.equal(opposite.kind, row.kind === "entered" ? "exited" : "entered");
    }
  }
});

test("score deltas use stable column IDs and unrounded inputs; scope and measured set changes withhold deltas", () => {
  const old = release(17, [a, b, c]);
  const swapped = release(18, [a, ["B", 82, 80, b[3]], c], draft => {
    draft.spec.measures.reverse();
    draft.columnIds!.reverse();
    draft.spec.rows.forEach(row => row.values.reverse());
  });
  const matched = compareMatrixPublications(old, swapped);
  assert.deepEqual(matched.warnings, []);
  assert.deepEqual(matched.rows.map(r => [r.rowId, r.scoreDelta, r.rankDelta]),
    [["B", 5, 0], ["A", 0, -1], ["C", 0, 0]]);
  for (const edit of [
    (draft: MatrixDraft) => { draft.weights[0] = 20; },
    (draft: MatrixDraft) => { draft.spec.measures[1].unit = "s"; },
    (draft: MatrixDraft) => { draft.spec.measures[0].better = "lower"; },
    (draft: MatrixDraft) => { draft.columnIds![0] = "other"; },
    (draft: MatrixDraft) => { draft.completeOnly = true; },
  ]) {
    const diff = compareMatrixPublications(old, release(18, [a, b, c], edit));
    assert.ok(diff.methodChanged && diff.rows.every(row => row.scoreDelta === null));
  }
  const partial = compareMatrixPublications(
    release(17, [a, b, c, ["X", 85, null, "Test"]]),
    release(18, [a, b, c, ["X", null, 110, "Test"]]),
  );
  const x = partial.rows.find(row => row.rowId === "X")!;
  assert.equal(x.before?.measured, x.after?.measured);
  assert.equal(x.scoreDelta, null);
  assert.match(x.reason!, /实测/);
  const label = compareMatrixPublications(old, release(18, [a, ["B", 78, 80, "API B · low"], c]));
  const changed = label.rows.find(row => row.rowId === "B")!;
  assert.match(changed.reason!, /标识/);
  assert.deepEqual([changed.beforeRank, changed.afterRank, changed.rankDelta, changed.scoreDelta], [1, 2, null, null]);
  const narrow = release(18, [a, ["B", 80.00000001, 80, b[3]], c]);
  assert.deepEqual(rankPublishedRows(narrow.snapshot).map(x => x.rank), [1, 2, 3]);
});

test("reject unrelated records, malformed order, duplicate IDs and altered raw inputs", () => {
  const old = release(17, [a, b, c]);
  const next = release(18, [a, b, c]);
  for (const override of [{ version: 17 }, { version: 1.5 }, { library: "other" }, { id: "other" }]) {
    assert.throws(() => compareMatrixPublications(old, { ...next, ...override }));
  }
  const bad = structuredClone(next);
  bad.snapshot.rows.reverse();
  assert.throws(() => compareMatrixPublications(old, bad));
  assert.throws(() => rankPublishedRows(bad.snapshot));
  const clone = structuredClone(next);
  clone.snapshot.rows[0].id = clone.snapshot.rows[1].id;
  assert.throws(() => compareMatrixPublications(old, clone));
  next.snapshot.rows[0].values[1] = 90;
  assert.throws(() => compareMatrixPublications(old, next));
});
