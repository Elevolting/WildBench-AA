import { formatExactValue, formatValue, type MetricChartSpec, type MetricRow, type ValueFormat } from "./chart-library/chart-spec";
import { exportedRankingMetrics } from "../../shared/ranking-columns";
import { competitionRanks, type RankedModel, type RankingDataset } from "./model-ranking";
import { publicationSource } from "./ranking-publication";
import { serviceLabel } from "./ranking-browser-state";
import { hasMeasurementEdit } from "../../shared/score-measurement";
import type { WeightedRowResult } from "./weighted-ranking";

function escapeText(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/[\\|`*_[\]~]/g, "\\$&");
}

function sourceLine(label: string, url: string): string {
  const name = escapeText(label);
  const destination = url.replace(/[\s<>\\]/g, char => encodeURIComponent(char));
  return /^https?:\/\//i.test(url) ? `来源：[${name}](<${destination}>)` : `来源：${name}`;
}

function tableRow(cells: readonly string[]): string {
  return `| ${cells.join(" | ")} |`;
}

export function rankingToMarkdown(dataset: RankingDataset, models: readonly RankedModel[]): string {
  const direction = dataset.sortDirection ?? "desc";
  const headers = ["排名", "模型", "厂商", ...exportedRankingMetrics(dataset.metric, dataset.costLabel ?? "成本(USD)", direction)];
  const ranks = competitionRanks(models, direction);
  return [
    `# ${escapeText(dataset.title)}`, "", sourceLine(publicationSource(dataset, models), dataset.sourceUrl), "",
    tableRow(headers.map(escapeText)), tableRow(["---:", ":---", ":---", "---:", "---:"]),
    ...models.map((model) => {
      const rank = ranks.get(model.score);
      const ci = model.ci == null ? "" : ` ± ${model.ci}`;
      const votes = model.votes == null ? "" : `（${model.votes} 票）`;
      return tableRow([rank === 1 ? "**#1**" : `#${rank}`, escapeText(serviceLabel(model)), escapeText(model.provider),
        String(model.score) + ci + votes, model.cost === null ? "—" : String(model.cost)]);
    }),
    ...models.filter(hasMeasurementEdit).flatMap(model => {
      const origin = model.originalMeasurement!;
      return ["", `- ${escapeText(serviceLabel(model))} 已编辑，原始分数 ${origin.score}，原始成本 ${origin.cost ?? "—"}。 ${sourceLine(origin.source, origin.sourceUrl)}`];
    }),
  ].join("\n");
}

export function columnLeaders(rows: readonly MetricRow[], colIndex: number, better: "higher" | "lower"): { best: number | null; second: number | null } {
  const values = [...new Set(rows.map(row => row.values[colIndex]).filter((v): v is number => v != null && Number.isFinite(v)))];
  values.sort((a, b) => better === "higher" ? b - a : a - b);
  return { best: values[0] ?? null, second: values[1] ?? null };
}

function matrixValue(value: number, format: ValueFormat): string {
  if (format === "date") return new Date(value).toISOString().replace(/T00:00:00\.000Z$/, "");
  return formatExactValue(value, format);
}

function scoreCell(value: number | null, format: ValueFormat, best: number | null, display: (value: number, format: ValueFormat) => string): string {
  if (value == null) return "—";
  const text = display(value, format);
  return value === best ? `**${text}**` : text;
}

export function matrixToMarkdown(spec: MetricChartSpec, weightedRows: readonly WeightedRowResult[], showWeighted: boolean, weightedFormat: ValueFormat): string {
  const leaders = spec.measures.map((measure, index) => columnLeaders(spec.rows, index, measure.better).best);
  const bestWeighted = Math.max(...weightedRows.flatMap(({ weightedScore }) => weightedScore === null ? [] : [weightedScore]));
  const headers = ["模型", "厂商", ...spec.measures.map(measure => measure.label), ...(showWeighted ? ["加权综合分〔计算结果〕"] : [])];
  return [
    `# ${escapeText(spec.title)}`, "", ...(spec.description ? [escapeText(spec.description), ""] : []),
    tableRow(headers.map(escapeText)), tableRow(headers.map((_, index) => index < 2 ? ":---" : "---:")),
    ...weightedRows.map(({ row, weightedScore, measured, possible }) => tableRow([escapeText(row.name), escapeText(row.provider),
      ...spec.measures.map((measure, index) => scoreCell(row.values[index], measure.format, leaders[index], matrixValue)),
      ...(showWeighted ? [`${scoreCell(weightedScore, weightedFormat, bestWeighted, formatValue)}（覆盖 ${measured}/${possible}）`] : []),
    ])), "", sourceLine(spec.source, spec.referenceUrl),
  ].join("\n");
}
