import assert from "node:assert/strict";
import { test } from "node:test";
import { boxColumns, boxStatisticColumns } from "../src/shared/charts/box-columns";

test("copy-facing box roles distinguish equal quartile/whisker labels without changing the chart labels", () => {
  assert.deepEqual(boxColumns([25, 75]).map(c=>c.label), ["P25", "P25", "P50", "P75", "P75"]);
  assert.deepEqual(boxStatisticColumns([25, 75]).map(c=>c.label),
    ["下须（P25）", "P25", "P50", "P75", "上须（P75）"]);
  assert.deepEqual(boxStatisticColumns([12.5, 85.125]).map(c=>c.label),
    ["下须（P12.5）", "P25", "P50", "P75", "上须（P85.125）"]);
  assert.deepEqual(boxStatisticColumns(undefined).map(c=>c.label), ["下须", "P25", "P50", "P75", "上须"]);
  assert.deepEqual(boxStatisticColumns([12.5, 85]).map(c=>c.key), ["low", "q1", "median", "q3", "high"]);
});
