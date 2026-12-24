import assert from "node:assert/strict";
import { test } from "node:test";
import { planProtectedPairedMatrix, serializeProtectedPairedMatrix } from "../src/shared/charts/paired-matrix-copy";
import { readChartDocument } from "../src/shared/charts/chart-document";
import type { Item } from "../src/shared/work-items";
import { publicStudioPairedChart, serializePublicStudioPairedChart } from "../src/app/builder/studio/_matrix/studio-paired-public-chart";

test("paired public chart exports actual two values, same names and units without any private work or stable ID", () => {
  const library = "synthetic-private-library";
  const payload = planProtectedPairedMatrix(JSON.stringify({
    kind: "paired", title: "同名配对", description: "作者说明", source: "演示公开出处", referenceUrl: "#",
    measures: ["旧版本", "新版本"].map(label => ({
      label, unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true, comparisonGroup: "原实测口径",
    })),
    rows: [
      { name: "同名", provider: "合成", group: "甲", values: [0, null] },
      { name: "同名", provider: "合成", group: "乙", values: [0.123456789, 0] },
    ],
  }), { library, id: "synthetic-private-source", version: 3 }, [0, 1], (kind, index) => kind + "-private-original-" + index);
  const id = "private-synthetic-target", document = serializeProtectedPairedMatrix(payload);
  const item: Item = { id, version: 1, body: { id, kind: "matrix", document } };
  const out = serializePublicStudioPairedChart(library, item);
  assert.deepEqual(readChartDocument(out), publicStudioPairedChart(library, item));
  const spec = readChartDocument(out).spec;
  assert.equal(spec.kind, "paired");
  if (spec.kind !== "paired") return;
  assert.deepEqual(spec.rows.map(row => [row.name, row.group, row.values]), [
    ["同名", "甲", [0, null]], ["同名", "乙", [0.123456789, 0]],
  ]);
  assert.equal(spec.description, "作者说明");
  assert.deepEqual(spec.measures.map(measure => [measure.unit, measure.reversed, measure.comparisonGroup]),
    [["ms", true, "原实测口径"], ["ms", true, "原实测口径"]]);
  for (const token of [id, library, "synthetic-private-source", "private-original", "privateOrigin", "sourceColumns"]) {
    assert.equal(out.includes(token), false, token);
  }
  assert.equal(item.body.document, document);
  assert.throws(() => publicStudioPairedChart("unjoined-scope", item), /同一工作库/);
});
