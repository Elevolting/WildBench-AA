import { matrixTableColumns } from "../../../../shared/matrix-paper-columns";
import { nativeDisplayFormat } from "../../../../shared/charts/native-unit-display";
import { formatExactValue, formatValue, type ChartMeasure } from "../../../../shared/charts/chart-spec";
import { ChartDataDisclosure, ChartDataTable, measureHeading } from "../../chart-data-table";
import type { MatrixVisuals } from "./studio-matrix-visuals";

export function matrixDisplayFormat(measure: ChartMeasure, combinationRoster: boolean) {
  if (!combinationRoster) return measure.format;
  if (!measure.unit && (measure.format === "usd" || measure.format === "percent")) return "number";
  return nativeDisplayFormat(measure);
}

/** Legacy rosters only control charts. A retained numeric reading must still be displayed in their tables. */
export function omittedTableCell(visuals: MatrixVisuals, row: number, column: number) {
  return visuals.publication.previewSpec.rows[row].values[column] === null &&
    visuals.visibleParticipation[column]?.includes(row) === false;
}

export function MatrixDataTable({ visuals }: { visuals: MatrixVisuals }) {
  const { draft, presentation, publication, previewLabels, visibleParticipation } = visuals;
  const { previewSpec: spec, publishedRows, weightedFormat, displayAverage, isNormalizedWeighted, combinationRoster } = publication;
  const { viewMode } = presentation;
  const table = viewMode === "table" ? matrixTableColumns(spec.measures, draft.columnIds, presentation.figureStyle?.frame) : null;
  const columns = table?.visible ?? spec.measures.map((_, i) => i);
  const measures = spec.measures.map(m => ({ ...m, format: matrixDisplayFormat(m, combinationRoster) }));
  const showScore = displayAverage || viewMode === "weighted-bar";
  const byRoster = viewMode === "coverage" || viewMode === "rank-distribution" || viewMode === "slope";
  const headings = columns.map(i => {
    const unit = draft.appearance.columnUnitLabels?.[draft.columnIds?.[i] ?? ""];
    return [table?.options[i]?.alias, measureHeading(measures[i]), unit && "登记单位 " + unit].filter(Boolean).join(" · ");
  });
  return <ChartDataTable caption={`当前图表 · ${publishedRows.length} 行 · ${columns.length} 项指标`}
    columns={["模型 / 配置", ...headings, ...(showScore ? [isNormalizedWeighted ? "归一化综合分" : "加权综合分", "计分覆盖"] : []), "厂商"]}
    rows={publishedRows.map(({ row, originalIndex, notEntered, weightedScore, measured, possible }) => [
      previewLabels[originalIndex], ...columns.map(i => {
        if (notEntered?.includes(i) || (table && omittedTableCell(visuals, originalIndex, i)) ||
            (byRoster && visibleParticipation[i]?.includes(originalIndex) === false)) return "未参评";
        const value = row.values[i];
        return value === null ? "缺测" : formatExactValue(value, measures[i].format);
      }),
      ...(showScore ? [weightedScore === null ? "未计分" : formatValue(weightedScore, combinationRoster ? "number" : weightedFormat), measured + " / " + possible] : []), row.provider,
    ])} />;
}

export function MatrixData({ visuals }: { visuals: MatrixVisuals }) {
  const { title, source } = visuals.draft.spec;
  return <ChartDataDisclosure id="studio-matrix-data" title={title} source={source}>
    <MatrixDataTable visuals={visuals} />
  </ChartDataDisclosure>;
}
