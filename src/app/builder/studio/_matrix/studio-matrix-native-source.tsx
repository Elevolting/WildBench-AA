import { MatrixCellInput } from "./studio-matrix-inputs";
import type { MatrixDraft } from "../../matrix-store";
import paint from "./studio-interval-matrix.module.css";
import { formatExactValue, type MetricChartSpec } from "../../../../shared/charts/chart-spec";

/** Authored source semantics belong to the artwork, not the author description
 * or a synthetic model row. The editable table stays a table of raw values. */
export function MatrixNativeSource({ spec }: { spec: MetricChartSpec }) {
  if (spec.kind === "baseline" && spec.reference) {
    const measure = spec.measures[0];
    return <div style={{ margin: "8px 16px", overflowWrap: "anywhere", lineHeight: 1.5 }} data-testid="matrix-native-source">
      <strong>原参考线：</strong>{spec.reference.label} · {formatExactValue(spec.reference.value, measure.format)}
      {measure.unit ? " · " + measure.unit : ""} · {measure.better === "lower" ? "越低越好" : "越高越好"}
      <div>此为作者指定参考值，不是参评模型，不计算综合分。普通可编辑 JSON 保留完整参考线。</div>
    </div>;
  }
  if (spec.kind === "cumulative") {
    const visible = spec.rows.filter(row => !row.hidden);
    const measured = visible.filter(row => row.values[0] !== null).length;
    return <div style={{ margin: "8px 16px", overflowWrap: "anywhere", lineHeight: 1.5 }} data-testid="matrix-native-source">
      <strong>经验累计分布原值</strong> · 有效观测 {measured}/{visible.length}
      <div>显示原始数值而非累计比例；缺测不计入分母，零值和并列保留，不按优劣标记或计算综合分。</div>
    </div>;
  }
  return null;
}

/** Original-kind records are deliberately narrower than the general matrix
 * editor: no hidden schema replacement or derivative scoring. */
export function MatrixNativeEditor({ draft, blocked, write }: {
  draft: MatrixDraft; blocked: boolean; write: (rowId: string, value: number | null) => void;
}) {
  const { spec, rowIds } = draft;
  if (!rowIds || (spec.kind !== "baseline" && spec.kind !== "cumulative")) return null;
  const measure = spec.measures[0];
  return <div className={paint.panel} data-studio-native-editor={spec.kind}>
    <MatrixNativeSource spec={spec} />
    <p>只编辑原始数值，保留作者参考或累计口径、原记录及原单位。完整 JSON 可恢复；原生图可复制回图库。</p>
    <fieldset className={paint.fields} disabled={blocked} aria-label="原始观测编辑">
      {spec.rows.map((row, i) => <article key={rowIds[i]} className={paint.record}>
        <p><strong>{row.name}</strong> · {row.provider} · {row.sourceObservation === undefined ? "当前第 " + (i+1) + " 行" : "来源记录第 " + row.sourceObservation + " 条"}{row.hidden && " · 已隐藏"}</p>
        <div className={paint.value}>
          <label htmlFor={"studio-native-cell-"+(i+1)}>{measure.label}{measure.unit ? " · "+measure.unit : ""}</label>
          <MatrixCellInput id={"studio-native-cell-"+(i+1)} label={"第 "+(i+1)+" 行 "+row.name+" · 原值"} format={measure.format}
            value={row.values[0]} onCommit={value => write(rowIds[i],value)} onNavigate={(input, dy) => {
              const target = input.ownerDocument.getElementById("studio-native-cell-"+(i+1+dy));
              if (!dy || !(target instanceof HTMLInputElement) || target.disabled) return false;
              target.focus(); return input.ownerDocument.activeElement === target;
            }} />
        </div>
      </article>)}
    </fieldset>
  </div>;
}
