import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { astraVersionExample } from "../src/app/builder/chart-library/astra-version-example";
import { BenchmarkEditionView } from "../src/app/builder/chart-library/benchmark-edition-view";
import { benchmarkEditionSourceUtf8, createBenchmarkEditionMatrixWork, exportUnlinkedBenchmarkEditionChart, readBenchmarkEditionMatrixWork } from "../src/shared/charts/benchmark-edition-matrix-work";
import { benchmarkEditionPairEditor, applyBenchmarkEditionInputs } from "../src/app/builder/studio/_matrix/studio-benchmark-edition-panel-model";
import { readChartDocument } from "../src/shared/charts/chart-document";

test("a missing value authored in a dated editable copy is not attributed to the original publisher", () => {
  const raw = JSON.stringify(astraVersionExample.spec);
  const source = { library: "synthetic-m20-edition", id: "synthetic-edition-source", version: 1,
    rawSha256: createHash("sha256").update(benchmarkEditionSourceUtf8(raw)).digest("hex") };
  const work = createBenchmarkEditionMatrixWork(raw, source, { editionOrdinals: [1, 2], metricOrdinals: [1, 2, 3],
    rowOrdinals: Array.from({ length: 11 }, (_, i) => i + 1) });
  const row = work.native.spec.rows.findIndex(r => r.name === "GPT-6.3 Astra (max)");
  const persistent = work.native.spec.rows.findIndex(r => r.name === "GPT-6.3 Astra (persistent)");
  const m = benchmarkEditionPairEditor(work, row + 1, 1);
  assert.equal(m.cells[1].current, 61);
  const edited = readBenchmarkEditionMatrixWork(applyBenchmarkEditionInputs(work, [
    { rowId: m.rowId, columnId: m.cells[1].columnId, input: { state: "missing" } },
  ]));
  const portable = exportUnlinkedBenchmarkEditionChart(edited), reopened = readChartDocument(portable);
  if (reopened.spec.kind !== "benchmark-editions") throw Error("expected edition chart");
  assert.equal(reopened.spec.valuesEdited, true);
  assert.equal(reopened.spec.rows[row].values[1], null);
  assert.equal(reopened.spec.rows[persistent].values[1], null);
  assert.equal(work.native.spec.rows[row].values[1], 61);
  assert.ok(!portable.includes(source.library) && !portable.includes(source.rawSha256));
  assert.deepEqual(reopened.spec.editions, work.native.spec.editions);
  for (const spec of [edited.native.spec, reopened.spec]) {
    const html = renderToStaticMarkup(<BenchmarkEditionView spec={spec} paletteMode="provider" dark={false} />);
    assert.match(html, /含作者编辑。— 表示当前稿缺值/);
    assert.match(html, /GPT-6.3 Astra \(max\) · 2026-12-23 核验 v5.1 · 当前稿缺值/);
    assert.match(html, /GPT-6.3 Astra \(persistent\) · 2026-12-23 核验 v5.1 · 当前稿缺值/);
    assert.equal((html.match(/aria-label="[^"]*当前稿缺值"/g) ?? []).length, 19);
    assert.doesNotMatch(html, /aria-label="[^"]*未报告"/);
    assert.equal((html.match(/data-testid="benchmark-edition-value"/g) ?? []).length, 66);
  }
  const original = renderToStaticMarkup(<BenchmarkEditionView spec={work.native.spec} paletteMode="provider" dark={false} />);
  assert.equal((original.match(/aria-label="[^"]*未报告"/g) ?? []).length, 18);
  assert.doesNotMatch(original, /当前稿缺值/);
  const zero = readBenchmarkEditionMatrixWork(applyBenchmarkEditionInputs(work, [
    { rowId: m.rowId, columnId: m.cells[1].columnId, input: { state: "value", text: "0" } },
  ]));
  assert.equal(zero.native.spec.rows[row].values[1], 0);
  const zeroHTML = renderToStaticMarkup(<BenchmarkEditionView spec={zero.native.spec} paletteMode="provider" dark={false} />);
  assert.match(zeroHTML, /GPT-6.3 Astra \(max\) · 2026-12-23 核验 v5.1 · 0 分/);
  assert.equal(JSON.stringify(astraVersionExample.spec), raw);
});
