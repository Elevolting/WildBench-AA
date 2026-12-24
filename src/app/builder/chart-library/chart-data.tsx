import { ChartDataDisclosure, ChartDataTable, exact, measureHeading } from "../chart-data-table";
import { bubbleProjection } from "../../../shared/charts/area-bubble";
import { histogramCounts } from "../../../shared/charts/histogram";
import { aggregateNativeQuarterSeries } from "../../../shared/charts/quarter-aggregation";
import { chartLabels, formatExactValue, type ChartSpec, type XYChartSpec } from "../../../shared/charts/chart-spec";
import type { ChartAppearance } from "../../../shared/charts/chart-document";
import type { ChartChoiceValues } from "./chart-preview";
import { nondominated, xyGroups, xyWindow } from "./xy-view";
import { MetricData } from "./metric-data";

interface GalleryDataProps {
  spec: ChartSpec;
  appearance: ChartAppearance;
  choices: ChartChoiceValues;
}

export function GalleryData(props: GalleryDataProps) {
  const { spec } = props;
  return <ChartDataDisclosure id="library-chart-data" source={spec.source} title={spec.title}>
    <ChartValues {...props} />
  </ChartDataDisclosure>;
}

function XYData({ spec, choices }: { spec: XYChartSpec; choices: ChartChoiceValues }) {
  if (spec.kind === "quarter") {
    const method = spec.quarterAggregation === "sum" ? "sum" : "median";
    const { quarters, series } = aggregateNativeQuarterSeries(spec.points, method);
    return <ChartDataTable caption={`按 UTC 季度取${method === "sum" ? "合计" : "中位数"} · ${spec.points.length} 条观测`}
      columns={["季度", "系列", measureHeading(spec.y), "样本数"]}
      rows={quarters.flatMap(q => series.map((name, index) =>
        [q.label, name, exact(q.values[index], spec.y), String(q.observationCounts[index])]))} />;
  }

  const { entries } = xyGroups(spec, false, true);
  const { segments, timeline, start, end } = xyWindow(spec, choices.range);
  const frontier = spec.kind === "frontier" || spec.kind === "linked"
    ? new Set(nondominated(spec.points, spec.x, spec.y)) : null;
  const points = entries.flatMap(({ label, items }) => segments(items).flatMap(segment =>
    segment.map(point => ({ label, point }))));
  const count = points.filter(({ point }) => !point.synthetic).length;
  return <>
    {timeline && spec.points.length > 0 && <p>日期范围 · {exact(start, spec.x)} 至 {exact(end, spec.x)}</p>}
    <ChartDataTable caption={`${chartLabels[spec.kind]} · ${count} 个观测点`}
      columns={["对象", "厂商", "系列", measureHeading(spec.x), measureHeading(spec.y), "样本数", "标记"]}
      rows={points.map(({ label, point }) => [
        point.name, point.provider, point.series && point.series !== label ? label + " · " + point.series : label,
        exact(point.x, spec.x), exact(point.y, spec.y), point.synthetic ? "不计" : String(point.samples ?? "未提供"),
        [point.synthetic && "阶梯延伸", !point.synthetic && point.breakBefore && "另起一段",
          point.order !== undefined && "顺序 " + point.order, frontier?.has(point) && "前沿"].filter(Boolean).join(" · ") || "观测",
      ])} />
    {!count && spec.kind === "calibration" && <p>当前观测中没有达到 20 个有效回答的分箱。</p>}
  </>;
}

export function ChartValues({ spec, choices, appearance }: GalleryDataProps) {
  if ("points" in spec) return <XYData spec={spec} choices={choices} />;
  if ("measures" in spec) return <MetricData spec={spec} choices={choices} appearance={appearance} />;
  const heading = measureHeading(spec.measure);
  const value = (n: number | null) => exact(n, spec.measure);
  const caption = `${chartLabels[spec.kind]} · ${spec.rows.length} 条观测`;
  switch (spec.kind) {
    case "histogram": {
      const { bins, below, above, missing } = histogramCounts(spec.edges, spec.rows.map(row => row.value));
      return <>
        <p>{heading} · 范围内 {spec.rows.length - below - above - missing} · 低于范围 {below} · 高于范围 {above} · 缺测 {missing}</p>
        <ChartDataTable caption={caption} columns={["分箱范围", "计数"]} rows={bins.map(bin => [
          `从 ${value(bin.low)} 到 ${value(bin.high)}，含左界，${bin.closedRight ? "含" : "不含"}右界`, String(bin.count),
        ])} />
      </>;
    }
    case "bullet":
      return <>
        <p>{heading}</p>
        <p>区间 · {spec.bands.map(band => `${band.label}（${value(band.low)} 至 ${value(band.high)}）`).join("、")}</p>
        <ChartDataTable caption={caption} columns={["对象", "厂商", "实际值", "目标值", "实际值减目标值"]}
          rows={spec.rows.map(row => {
            const delta = row.actual === null || row.target === null ? null : row.actual - row.target;
            return [row.name, row.provider, value(row.actual), value(row.target), delta === null ? "缺测" :
              (delta > 0 ? "+" : "") + (spec.measure.format === "percent" ? formatExactValue(delta, "number") + " 个百分点" : value(delta))];
          })} />
      </>;
    case "area-bubble": {
      const { omitted } = bubbleProjection(spec.rows, spec.x.reversed, spec.y.reversed);
      return <ChartDataTable caption={`${caption} · 入图 ${spec.rows.length - omitted} · 缺测未入图 ${omitted}`}
        columns={["对象", "厂商", measureHeading(spec.x), measureHeading(spec.y), "面积 · " + heading]}
        rows={spec.rows.map(row => [row.name, row.provider, exact(row.x, spec.x), exact(row.y, spec.y), value(row.area)])} />;
    }
    case "band-line":
      return <>
        <p>{heading} · 中值缺测时折线断开，任一界缺测时区间带断开。</p>
        <ChartDataTable caption={caption} columns={["对象", "厂商", measureHeading(spec.x), "下界", "中值", "上界", "分段"]}
          rows={[...spec.rows].sort((a, b) => a.x - b.x).map(row => [row.name, row.provider, exact(row.x, spec.x),
            value(row.low), value(row.value), value(row.high), row.breakBefore ? "另起一段" : "按观测连接"])} />
      </>;
    case "interval":
      return <ChartDataTable caption={caption} columns={["对象", "厂商", "下界", heading, "上界", "样本数", "排名范围"]}
        rows={spec.rows.map(row => [row.name, row.provider, value(row.low), value(row.value), value(row.high),
          String(row.samples ?? "未提供"), row.rankRange || "未提供"])} />;
    case "box": {
      const tails = spec.whiskerPercentiles;
      return <ChartDataTable caption={caption} columns={["对象", "厂商", tails ? "P" + tails[0] : "下须",
        "第一四分位数", "中位数 · " + heading, "第三四分位数", tails ? "P" + tails[1] : "上须"]}
        rows={spec.rows.map(row => [row.name, row.provider, value(row.low), value(row.q1), value(row.median), value(row.q3), value(row.high)])} />;
    }
  }
}
