import { formatExactValue, formatValue, type MetricChartSpec, type MetricRow, type ValueFormat } from "./chart-library/chart-spec";
import { featuredColumn, rankingHeaders, serviceColumns } from "./_leaderboards/ranking-table-export";
import { competitionRanks, type RankedModel, type RankingDataset } from "./model-ranking";
import { publicationAttribution, publicationSource } from "./ranking-publication";
import { serviceLabel } from "./_leaderboards/ranking-filters-data";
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
  const details = [...serviceColumns, featuredColumn].filter(([key]) => models.some(row => row[key] != null));
  const headers = ["排名", ...rankingHeaders(dataset), ...details.map(([, label]) => label)];
  const ranks = competitionRanks(models, direction);
  const { sourceUrl } = publicationAttribution(dataset, models);
  const linkedSources = new Map<string, string>();
  for (const { originalMeasurement: origin } of models) {
    if (origin && origin.sourceUrl !== "#" && origin.sourceUrl !== sourceUrl) linkedSources.set(origin.sourceUrl, origin.source);
  }
  return [
    `# ${escapeText(dataset.title)}`, "", sourceLine(publicationSource(dataset, models), sourceUrl), "",
    ...[...linkedSources].flatMap(([url, label]) => [sourceLine(label, url), ""]),
    tableRow(headers.map(escapeText)), tableRow(["---:", ":---", ":---", "---:", "---:",
      ...details.map(([key]) => key === "taskMinutes" ? "---:" : ":---")]),
    ...models.map((model) => {
      const rank = ranks.get(model.score);
      const ci = model.ci == null ? "" : ` ± ${model.ci}`;
      const votes = model.votes == null ? "" : `（${model.votes} 票）`;
      return tableRow([rank === 1 ? "**#1**" : `#${rank}`, escapeText(model.name), escapeText(model.provider),
        String(model.score) + ci + votes, model.cost === null ? "—" : String(model.cost),
        ...details.map(([key]) => {
          const value = model[key];
          if (typeof value === "boolean") return value ? "是" : "否";
          return escapeText(String(value ?? ""));
        }),
      ]);
    }),
    ...models.flatMap(model => {
      const origin = model.originalMeasurement;
      const identity = model.originalIdentity;
      const edited = hasMeasurementEdit(model);
      if (!origin || (!identity && !edited)) return [];
      const original = identity ? `原配置：${escapeText(serviceLabel(identity))} · ${escapeText(identity.provider)}。` : "";
      const values = edited ? `已编辑，原始分数 ${origin.score}，原始副轴值 ${origin.cost ?? "—"}。` : "";
      return ["", `- ${escapeText(serviceLabel(model))} ${original}${values} ${sourceLine(origin.source, origin.sourceUrl)}`];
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
