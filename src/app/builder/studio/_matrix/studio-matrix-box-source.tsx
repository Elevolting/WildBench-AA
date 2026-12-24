import { boxStatisticColumns } from "../../../../shared/charts/box-columns";
import type { BoxMatrixTransfer } from "../../../../shared/charts/box-matrix-transfer";
import type { MetricChartSpec } from "../../../../shared/charts/chart-spec";
import styles from "../../builder.module.css";

export function MatrixBoxSource({ transfer, spec, columnIds }: {
  transfer?: BoxMatrixTransfer;
  spec: MetricChartSpec;
  columnIds?: readonly string[];
}) {
  if (!transfer) return null;
  const { sourceMeasure, whiskerPercentiles } = transfer;
  const statistics = boxStatisticColumns(whiskerPercentiles);
  const renamed = statistics.flatMap(({ key, label }) => {
    const index = columnIds?.indexOf(transfer.columnIds[key]) ?? -1;
    const measure = spec.measures[index];
    return measure && measure.label !== label ? [`${measure.label} = ${label}`] : [];
  });
  return <div data-matrix-box-source="" className={styles.scoreCaption}
    style={{ padding: "0 18px 10px", overflowWrap: "anywhere", color: "var(--ink)" }}>
    <div>原箱线指标：<strong>{sourceMeasure.label}</strong>
      {" · "}{sourceMeasure.unit ?? "单位未登记"} · {sourceMeasure.better === "lower" ? "越低越好" : "越高越好"}
      {" · "}{sourceMeasure.reversed ? "原轴反转" : "原轴正向"}</div>
    <div>五数口径：{statistics.map(column => column.label).join(" · ")}</div>
    {renamed.length > 0 && <div>已改列名与原角色：{renamed.join("；")}</div>}
  </div>;
}
