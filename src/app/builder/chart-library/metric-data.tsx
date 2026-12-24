import { selectableRowIndices, supportsModelSelection } from "../../../shared/charts/chart-definitions";
import { ChartDataTable, exact, measureHeading } from "../chart-data-table";
import { matrixRowLabels } from "../matrix-row-labels";
import { chartLabels, formatValue, type MetricChartSpec, type BenchmarkEditionsChartSpec } from "../../../shared/charts/chart-spec";
import type { ChartAppearance } from "../../../shared/charts/chart-document";
import type { ChartChoiceValues } from "./chart-preview";
import { columnMeasureIndex } from "./metric-views";
import { segmentShare, segmentTotal } from "./metric-grouped-bars";
import { eloWinPercent, percentile, standardize, weightedScores } from "./personality-views";
import { orderedBy, rankColumns, ranksFor, rankViewMode } from "./rank-data";

interface MetricDataProps {
  spec: MetricChartSpec | BenchmarkEditionsChartSpec;
  appearance: ChartAppearance;
  choices: ChartChoiceValues;
}

function scopeRows(spec: MetricDataProps["spec"], choices: ChartChoiceValues) {
  if (spec.kind === "fingerprint") return [choices.fingerprint ?? 0];
  if (spec.kind === "trait-elo") return [choices.first ?? 0, choices.second ?? 1];
  if (!supportsModelSelection(spec)) return spec.rows.flatMap((row, i) => row.hidden ? [] : [i]);
  const all = selectableRowIndices(spec);
  if (!spec.selection) return all;
  const allowed = new Set(all);
  return spec.selection.filter(index => allowed.has(index));
}

function PersonalityData({ spec, choices }: Pick<MetricDataProps, "spec" | "choices">) {
  const labels = matrixRowLabels(spec.rows);
  if (spec.kind === "trait-elo") {
    const [left, right] = scopeRows(spec, choices);
    if (!spec.rows[left] || !spec.rows[right]) return <p>配对比较需要两个对象。</p>;
    return <ChartDataTable caption="配对比较 · 两个对象" columns={["特质", "A · " + labels[left], "B · " + labels[right], "A 预测胜率"]}
      rows={spec.measures.map((measure, i) => {
        const a = spec.rows[left].values[i], b = spec.rows[right].values[i];
        return [measureHeading(measure), exact(a, measure), exact(b, measure),
          a === null || b === null ? "缺测" : formatValue(eloWinPercent(a, b), "percent")];
      })} />;
  }
  const pool = standardize(spec.measures, spec.rows);
  if (spec.kind === "fingerprint") {
    const index = choices.fingerprint ?? 0;
    if (!spec.rows[index]) return <p>当前没有可显示的模型。</p>;
    return <ChartDataTable caption={`${labels[index]} · 与 ${spec.rows.length} 个模型对照`}
      columns={["特质", "原值", "相对均值的标准差倍数"]}
      rows={spec.measures.map((measure, column) => {
        const z = pool.values[index][column];
        return [measureHeading(measure), exact(spec.rows[index].values[column], measure),
          z === null ? "无法标准化" : (z > 0 ? "+" : "") + formatValue(z, "number")];
      })} />;
  }
  const weights = spec.weights ?? spec.measures.map(() => 1);
  const scores = weightedScores(spec.rows, pool, weights);
  const ordered = [...scores].sort((a, b) => b.score - a.score);
  return <ChartDataTable caption={`权重排名 · 纳入 ${scores.length} / ${spec.rows.length} 个对象`}
    columns={["对象", "百分位", "加权 z", ...spec.measures.map((m, i) => measureHeading(m) + " · 权重 " + weights[i])]}
    rows={ordered.map(({ row, index, score }, i) => [
      labels[index], percentile(score, scores).toFixed(1) +
        (ordered[i - 1]?.score === score || ordered[i + 1]?.score === score ? "（并列）" : ""),
      score.toFixed(2), ...row.values.map((value, c) => exact(value, spec.measures[c])),
    ])} />;
}

export function MetricData({ spec, choices, appearance }: MetricDataProps) {
  if (spec.kind === "fingerprint" || spec.kind === "trait-elo" || spec.kind === "personality-ranking") {
    return <PersonalityData spec={spec} choices={choices} />;
  }
  const labels = matrixRowLabels(spec.rows);
  const indices = scopeRows(spec, choices);
  const rows = indices.map(index => spec.rows[index]);
  const frame = appearance.figureStyle?.frame;
  const matrix = spec.kind === "matrix";
  const table = matrix && (choices.mode ?? rankViewMode(frame)) === "table";
  const rank = matrix || spec.kind === "column" || spec.kind === "category";
  const ranks = rank ? ranksFor({ measures: spec.measures, rows }) : [];
  const layout = table ? rankColumns(spec, frame?.rankColumns, frame?.rankOrder, choices.order ?? 0) : null;
  const order = spec.kind === "column" ? columnMeasureIndex(spec, appearance.metricLabel) : layout?.effectiveOrder ?? 0;
  const columns = layout?.visible ?? (rank && !matrix ? [order] : spec.measures.map((_, i) => i));
  const sorted = rank ? orderedBy(ranks[order], rows.length) : rows.map((_, i) => i);
  const showGroup = rows.some(row => row.group !== row.provider);
  const stacked = spec.kind === "stack" || spec.kind === "share" || spec.kind === "ternary";
  const marks = new Map(appearance.columnMarks?.map(mark => [mark.id, mark.label]));
  const headers = columns.map(i => {
    const measure = spec.measures[i];
    const alias = layout?.options[i]?.alias;
    const prefix = spec.kind === "benchmark-editions" ? spec.editions[i % 2].label : alias;
    return [prefix, measureHeading(measure)].filter(Boolean).join(" · ");
  });
  return <>
    {spec.kind === "benchmark-editions" && spec.editions.map((edition, i) =>
      <p key={i}>{edition.label} · {edition.protocol} · {edition.source}</p>)}
    {spec.reference && <p>参考线 · {spec.reference.label} · {exact(spec.reference.value, spec.measures[0])}</p>}
    {rank && <p>按{spec.measures[order].label}排序 · {ranks[order].size} 项有值 · 同分并列，缺测不排名。</p>}
    <ChartDataTable caption={`${chartLabels[spec.kind]} · 已选 ${rows.length} 项`}
      columns={["对象", ...headers, ...(stacked ? ["合计"] : []), "厂商", ...(showGroup ? ["分组"] : [])]}
      rows={sorted.map(index => {
        const row = rows[index];
        const name = labels[indices[index]];
        const alias = row.galleryRowId && marks.get(row.galleryRowId);
        const total = stacked ? segmentTotal(row.values) : null;
        const cells = columns.map(column => {
          const value = row.values[column];
          const text = exact(value, spec.measures[column]);
          const placement = ranks[column]?.get(index);
          if (placement) return text + `（${placement.tied > 1 ? "并列" : ""}第 ${placement.rank} 名）`;
          if (value !== null && (spec.kind === "share" || spec.kind === "ternary")) {
            const share = segmentShare(value, total);
            return text + (share === null ? "（无占比）" : "（" + formatValue(share, "percent") + "）");
          }
          return text;
        });
        return [alias ? alias + " · " + name : name, ...cells, ...(stacked ? [exact(total, spec.measures[0])] : []),
          row.provider, ...(showGroup ? [row.group] : [])];
      })} />
  </>;
}
