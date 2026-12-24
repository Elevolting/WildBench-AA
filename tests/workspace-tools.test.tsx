import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ChartPaper, ChartView, chartDrawing } from "../src/app/builder/chart-library/chart-library-artwork";
import { workMenuCodes } from "../src/app/builder/project-menu-labels";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { framePresets } from "../src/shared/figure-frame";

test("directory codes distinguish the same title and suffix, independent of recent ordering", () => {
  const ids = ["A-123456", "other-abc123", "B-123456", "short"];
  const codes = workMenuCodes(ids);
  assert.deepEqual(codes, ["A-123456", "abc123", "B-123456", "short"]);
  assert.deepEqual(workMenuCodes(ids.slice().reverse()), codes.slice().reverse());
});

test("framed column paper keeps the selected metric and the saved title outside the editing draft", () => {
  const axis = { format: "number", scale: "linear", reversed: false };
  const { spec, appearance } = readChartDocument(JSON.stringify({
    kind: "column", title: "Saved comparison", description: "Measured", source: "Fixture", referenceUrl: "#",
    measures: [{ ...axis, label: "Score", better: "higher" }, { ...axis, label: "Latency", better: "lower" }],
    rows: [{ name: "A", provider: "Local", group: "G", values: [7, 0] }],
  }));
  const frame = framePresets.find(preset => preset.id === "report")?.frame;
  assert.ok(frame);
  const settings = { ...appearance, metricLabel: "Latency" };
  const drawing = chartDrawing(spec, settings);
  const readOnly = () => { throw new Error("Rendering must not make a change."); };
  const html = renderToStaticMarkup(
    <ChartPaper spec={spec} drawing={drawing} frame={frame} place="gallery" rangeControlHost={null}
      inlineTitle={{ available: true, value: "Uncommitted title", start: readOnly, change: readOnly, save: readOnly, cancel: readOnly }}>
      <ChartView spec={spec} library={{ settings, update: readOnly }} paletteMode={settings.paletteMode}
        labelPosition={drawing.position} dark={drawing.dark} selectionVisible onSelect={readOnly} onWeightsChange={readOnly} />
    </ChartPaper>,
  );
  assert.match(html, /Saved comparison/);
  assert.match(html, /Latency/);
  assert.doesNotMatch(html, /Uncommitted title|library-title-draft|library-model-selection|library-metric-select/);
});
