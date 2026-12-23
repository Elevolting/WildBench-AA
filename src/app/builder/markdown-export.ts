import { nativeDisplayFormat } from "../../shared/charts/native-unit-display";
import { participantCaption, participantLabelScope, participantNameFor } from "../../shared/participant-display";
import { formatExactValue, formatValue, isScoreMeasure, type MetricChartSpec, type MetricRow, type ValueFormat } from "./chart-library/chart-spec";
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
  const displayName=participantNameFor(dataset.models);
  const direction = dataset.sortDirection ?? "desc";
  const details = [...serviceColumns, featuredColumn].filter(([key]) => models.some(row => key === "taskMinutes" ? row[key] !== undefined : row[key] != null));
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
      return tableRow([rank === 1 ? "**#1**" : `#${rank}`, escapeText(displayName(model)), escapeText(model.provider),
        String(model.score) + ci + votes, model.cost === null ? "—" : String(model.cost),
        ...details.map(([key]) => {
          const value = model[key];
          if (typeof value === "boolean") return value ? "是" : "否";
          if (key === "taskMinutes" && value === null) return "—";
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
      return ["", `- ${escapeText(model.participant ? displayName(model) : serviceLabel(model))} ${original}${values} ${sourceLine(origin.source, origin.sourceUrl)}`];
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

export function matrixToMarkdown(spec: MetricChartSpec, weightedRows: readonly WeightedRowResult[], showWeighted: boolean, weightedFormat: ValueFormat, scope:readonly MetricRow[]=spec.rows, rawHandoff=false): string {
  const displayName=participantNameFor(scope);
  // A private handoff's selected row is an exact observation, not a title/entrant lookup.
  // Multiple observations may share both name and entrant ID but have different display captions.
  const handoffRows=rawHandoff?participantLabelScope(scope):undefined;
  const displayRow=(row:MetricRow, originalIndex:number)=>{
    if(!handoffRows)return displayName(row);
    const original=handoffRows[originalIndex];
    if(!original||original.name!==row.name||original.participant!==row.participant)throw new TypeError("选定原值行身份已变化；请重新核对复制范围。");
    const caption=participantCaption(original);
    return caption?row.name+" · "+caption:row.name;
  };
  const typed=rawHandoff||scope.some(row=>row.participant);
  const formats=spec.measures.map(measure=>typed ? (!measure.unit && (measure.format==="usd"||measure.format==="percent") ? "number" : nativeDisplayFormat(measure)) : measure.format);
  const nativeRaw = spec.kind === "baseline" || spec.kind === "cumulative";
  const leaders = spec.measures.map((measure, index) => !rawHandoff && spec.kind !== "cumulative" && isScoreMeasure(measure) ? columnLeaders(spec.rows, index, measure.better).best : null);
  showWeighted = showWeighted && !nativeRaw && !rawHandoff;
  const note = spec.kind === "baseline" && spec.reference
    ? "原参考线：" + escapeText(spec.reference.label) + " · " + formatExactValue(spec.reference.value, spec.measures[0].format) + (spec.measures[0].unit ? " · " + escapeText(spec.measures[0].unit) : "") + "（作者指定，不作为参评模型）"
    : spec.kind === "cumulative" ? "经验累计分布原值 · 有效观测 " + spec.rows.filter(row=>row.values[0] !== null).length + "/" + spec.rows.length + "（累计口径为小于或等于阈值；缺测不计分母；不计算综合分，完整图型请用可编辑 JSON）" : undefined;
  const bestWeighted = Math.max(...weightedRows.flatMap(({ weightedScore }) => weightedScore === null ? [] : [weightedScore]));
  const headers = ["模型", "厂商", ...spec.measures.map(measure => typed ? `${measure.label}〔${measure.unit ? "登记单位："+measure.unit : "未登记单位"}〕` : measure.label), ...(showWeighted ? ["加权综合分〔计算结果〕"] : [])];
  return [
    `# ${escapeText(spec.title)}`, "", ...(spec.description ? [escapeText(spec.description), ""] : []),
    ...(note ? [note, ""] : []),
    tableRow(headers.map(escapeText)), tableRow(headers.map((_, index) => index < 2 ? ":---" : "---:")),
    ...weightedRows.map(({ row, originalIndex, weightedScore, measured, possible, notEntered }) => tableRow([escapeText(displayRow(row,originalIndex)), escapeText(row.provider),
      ...spec.measures.map((measure, index) => notEntered?.includes(index) ? "未参评" : scoreCell(row.values[index], formats[index], leaders[index], matrixValue)),
      ...(showWeighted ? [`${scoreCell(weightedScore, typed ? "number" : weightedFormat, bestWeighted, formatValue)}（覆盖 ${measured}/${possible}）`] : []),
    ])), "", sourceLine(spec.source, spec.referenceUrl),
  ].join("\n");
}
