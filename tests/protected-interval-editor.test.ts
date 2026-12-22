import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareProtectedIntervalEdit, type IntervalValueKey } from "../src/app/builder/chart-library/protected-interval-editor-draft";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { createProtectedIntervalDocument, projectPublicIntervalDocument,
  serializeProtectedIntervalDocument } from "../src/shared/charts/protected-interval-document";

function fixture(scale: "linear" | "log" = "linear", format: "number" | "percent" = "number") {
  const input = readChartSpec(JSON.stringify({
    kind: "interval", title: "合成区间", description: "作者原句（不要改）", source: "原出处", referenceUrl: "#",
    measure: { label: "原指标", unit: format === "percent" ? "%" : "ms", format, scale, better: "lower", reversed: true },
    rows: [
      { name: "同名", provider: "同厂", low: scale === "log" ? 1e-15 : -2, value: scale === "log" ? 1 : 0, high: 2,
        samples: 0, rankRange: "并列 2–4" },
      { name: "同名", provider: "同厂", low: 1, value: 2, high: 8, samples: null, rankRange: "第5-7（开放）" },
    ],
  }));
  if (input.kind !== "interval") throw new Error("fixture");
  const { payload } = planEditableIntervalMatrixCopy(input, undefined, (kind, index) => kind + "-synth-" + index);
  return createProtectedIntervalDocument({ ...payload.draft, intervalTransfer: payload.intervalTransfer },
    { library: "synth-library", id: "synth-work", version: 5 }, ["row-synth-1", "row-synth-0"]);
}

test("interval editor targets the chosen same-name stable ID and preserves zero, missing, ranks, axis and author", () => {
  const original = fixture(), bytes = serializeProtectedIntervalDocument(original);
  const selected = original.document.spec.rows.find(row => row.value.samples === 0)!;
  const result = prepareProtectedIntervalEdit(original, new Map([[selected.targetRowId, { low: "-3", value: "0", high: "4" }]]));
  assert.equal(result.kind, "ready");
  if (result.kind !== "ready") return;
  const { next } = result;
  const visual = projectPublicIntervalDocument(next);
  assert.deepEqual(visual.spec.rows, [
    { name: "同名", provider: "同厂", low: -3, value: 0, high: 4, samples: 0, rankRange: "并列 2–4" },
    { name: "同名", provider: "同厂", low: 1, value: 2, high: 8, samples: null, rankRange: "第5-7（开放）" },
  ]);
  assert.deepEqual(visual.spec.measure, original.document.spec.measure);
  assert.equal(visual.spec.description, original.document.spec.description);
  assert.deepEqual(next.privateOrigin, original.privateOrigin);
  assert.deepEqual(next.document.appearance, original.document.appearance);
  assert.deepEqual(next.document.spec.rows.map(row => row.targetRowId), original.document.spec.rows.map(row => row.targetRowId));
  assert.equal(serializeProtectedIntervalDocument(original), bytes);
  assert.deepEqual(prepareProtectedIntervalEdit(original, new Map([[selected.targetRowId, { value: "０.００" }]])), { kind: "unchanged" });
  assert.equal(prepareProtectedIntervalEdit(original, new Map([["stale-row", { low: "0" }]])).kind, "invalid");
});

test("interval editor refuses invalid visible input instead of saving the last valid value", () => {
  const original = fixture();
  const { targetRowId } = original.document.spec.rows.find(row => row.value.samples === 0)!;
  for (const value of ["", "  ", "-", "NaN", "Infinity", "1e100", "1e-500", "1.2.3", "-0", "−0.00", "－０e6"]) {
    const result = prepareProtectedIntervalEdit(original, new Map([[targetRowId, { value }]]));
    assert.equal(result.kind, "invalid", value);
    if (result.kind === "invalid") assert.equal(result.field, "value", value);
  }
  for (const [field, value] of [["low", "1"], ["value", "3"], ["high", "-1"]] as [IntervalValueKey, string][]) {
    const result = prepareProtectedIntervalEdit(original, new Map([[targetRowId, { [field]: value }]]));
    assert.equal(result.kind, "invalid");
    if (result.kind === "invalid") assert.match(result.message, /下界 ≤ 主值 ≤ 上界/);
  }
});

test("interval editor retains minimum log bound and original percent semantics, with no hidden conversion", () => {
  const log = fixture("log");
  const { targetRowId } = log.document.spec.rows.find(row => row.value.samples === 0)!;
  assert.equal(prepareProtectedIntervalEdit(log, new Map([[targetRowId, { low: "1e-16" }]])).kind, "invalid");
  const tied = prepareProtectedIntervalEdit(log, new Map([[targetRowId, { low: "1", value: "1", high: "1" }]]));
  assert.equal(tied.kind, "ready");

  const percent = fixture("linear", "percent");
  const rowId = percent.document.spec.rows.find(row => row.value.samples === 0)!.targetRowId;
  const result = prepareProtectedIntervalEdit(percent, new Map([[rowId, { value: "１.５％" }]]));
  assert.equal(result.kind, "ready");
  if (result.kind === "ready") assert.equal(result.next.document.spec.rows.find(row => row.targetRowId === rowId)?.value.value, 1.5);
});
