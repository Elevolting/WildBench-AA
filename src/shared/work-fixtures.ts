import type { LegacyEntry } from "./work-items";
import { defaultMatrixAppearance, serializeMatrixDraft } from "./matrix-document";
import { defaultMatrixPresentation } from "./matrix-presentation";
import type { MetricChartSpec } from "./charts/chart-spec";

// Synthetic data only. No evaluation claims, browser reads, account names or profile paths.
export function legacyFixtures(): LegacyEntry[] {
  const meta = { description: "隔离样例", source: "QA", referenceUrl: "#" };
  const measures = ["M1", "M2", "M3", "M4"].map(label => ({
    label, format: "percent" as const, better: "higher" as const, scale: "linear" as const, reversed: false,
  }));
  const row = (name: string, values: (number | null)[]) => ({ name, provider: "QA", group: "QA", publicApi: null, values });
  const chart: MetricChartSpec = {
    ...meta, title: "图表示例", kind: "column", measures: measures.slice(0, 1),
    rows: [row("甲", [50]), row("乙", [75])],
  };
  function matrix(title: string, rows: MetricChartSpec["rows"], completeOnly: boolean) {
    const columns = measures.slice(0, rows[0].values.length);
    return serializeMatrixDraft({
      presetId: "custom-saved", spec: { ...meta, title, kind: "matrix", measures: columns, rows },
      weights: columns.map(() => 1), sortByWeighted: true, completeOnly,
      presentation: defaultMatrixPresentation(completeOnly ? "weighted-bar" : "table"),
      appearance: defaultMatrixAppearance, artwork: { logos: [], entries: [] },
    });
  }
  const provider = { provider: "QA", cost: 7.25, publicApi: null };
  const board = {
    id: "example", updatedAt: "2026-12-12T00:00:00.000Z", customColors: {},
    dataset: { title: "旧版单榜样例", source: "QA", sourceUrl: "#", metric: "样例分数", models: [
      { ...provider, name: "甲", score: 99, hidden: true, originalMeasurement: { score: 65, cost: 7.25, source: "QA", sourceUrl: "#" } },
      { ...provider, name: "乙", score: 31 },
    ] },
  };
  return [
    { key: "aa-builder-leaderboards-v2", raw: JSON.stringify({ activeId: board.id, boards: [board] }) },
    { key: "aa-builder-matrix-v2", raw: matrix("WAI v2", [row("WAI v2", [74.375, null, null, null])], false) },
    { key: "aa-builder-matrix-v2:work-coverage", raw: matrix("完整记录", [
      row("Complete", [0, 82, 91.2]), row("Missing", [80, null, 50]), { ...row("Hidden", [99, 99, 99]), hidden: true },
    ], true) },
    { key: "wildbench.chart-library.v1:custom-chart", raw: JSON.stringify({ source: "QA", needsDownload: true,
      document: JSON.stringify({ ...chart, libraryAppearance: { theme: "warm", paletteMode: "distinct", labelPosition: "top" } }) }) },
    { key: "aa-builder-custom-providers-v1", raw: JSON.stringify({ QA: { name: "QA", alias: "示例厂商", color: "#7c3aed",
      logo: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" } }) },
    { key: "aa-builder-matrix-v2:work-broken", raw: '\uFEFF{"title":"坏件"\r\n' },
  ];
}
