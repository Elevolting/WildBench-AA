import { useState } from "react";
import { PublicSourceEditor, sourceApply } from "./work-public-source-editor";
import { type MatrixDraft } from "../matrix-store";
import { defaultMatrixPresentation } from "../../../shared/matrix-presentation";
import { editMatrixCell } from "../../../shared/matrix-value-edit";
import { matrixPublication } from "./_matrix/matrix-publication";
import styles from "./work-hub.module.css";

export function MatrixFields({ data, update, invalid, mark }: {
  data: MatrixDraft; update: (draft: MatrixDraft) => void;
  invalid: string[]; mark: (id: string, bad: boolean) => void;
}) {
  const { rows, measures } = data.spec;
  const nameCounts = new Map<string, number>();
  for (const { name } of rows) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  function rowLabel(row: typeof rows[number], index: number) {
    if ((nameCounts.get(row.name) ?? 0) < 2) return row.name;
    return [row.name, row.provider, data.rowIds?.[index] ?? "本稿第 " + (index + 1) + " 行"].filter(Boolean).join(" · ");
  }
  const [weightText, setWeightText] = useState<Record<string, string>>({});
  const weightErrors = invalid.filter(id => id.startsWith("work-weight-")).length;
  const cellErrors = invalid.filter(id => id.startsWith("work-cell-")).length;
  const result = matrixPublication(data, defaultMatrixPresentation("weighted-bar"));
  return <>
    <div className={styles.inline}>
      <label><input type="checkbox" checked={Boolean(data.completeOnly)}
        onChange={e => update({ ...data, completeOnly: e.target.checked })} /> 仅完整记录计分</label>
      <span>原件 {rows.length} 行 · 发布 {result.publishedRows.length} 行</span>
    </div>
    <div className={styles.scroll}>
      <table>
        <thead><tr><th>模型</th><th>隐藏</th>{measures.map((m, i) => <th key={i}>{m.label}</th>)}</tr></thead>
        <tbody>
          <tr><th colSpan={2}>权重</th>{measures.map((m, i) => {
            const id = `work-weight-${i}`;
            const bad = invalid.includes(id);
            return <td key={i}>
              <input id={id} type="number" aria-label={m.label + " 权重"} min={0} max={100} step="any" required
                aria-invalid={bad || undefined} aria-describedby={bad ? "work-number-error" : undefined}
                value={bad ? weightText[id] : data.weights[i]} onInput={event => {
                  const field = event.currentTarget;
                  const value = field.valueAsNumber;
                  // Unlike a missing measurement, a blank weight cannot stand for zero.
                  if (!field.validity.valid || !Number.isFinite(value) || value < 0 || value > 100) {
                    const text = field.value;
                    setWeightText(previous => ({ ...previous, [id]: text }));
                    return mark(id, true);
                  }
                  if (bad) mark(id, false);
                  update({ ...data, weights: data.weights.map((n, j) => i === j ? value : n) });
                }} />
            </td>;
          })}</tr>
          {rows.map((row, i) => <tr key={data.rowIds?.[i] ?? i} data-work-row-id={data.rowIds?.[i]}>
            <th scope="row">{rowLabel(row, i)}</th><td><input type="checkbox" aria-label={"隐藏 " + rowLabel(row, i)} checked={Boolean(row.hidden)}
              onChange={e => update({ ...data, spec: { ...data.spec, rows: rows.with(i, { ...row, hidden: e.target.checked }) } })} /></td>
            {row.values.map((value, j) => {
              const id = `work-cell-${i}-${j}`;
              const bad = invalid.includes(id);
              return <td key={j}><input id={id} disabled={invalid.includes(sourceApply)} type="number" step="any" aria-label={rowLabel(row, i) + " " + measures[j].label}
                aria-invalid={bad || undefined} aria-describedby={bad ? "work-number-error" : undefined}
                value={bad ? "" : value ?? ""} placeholder="缺测"
                onInput={event => {
                  // An incomplete number and an intentional deletion both expose "".
                  // Listen for input, not change/blur: React can coalesce equal empty values.
                  const field = event.currentTarget;
                  if (field.validity.badInput) return mark(id, true);
                  if (bad && field.value === "" && document.activeElement !== field) return;
                  if (bad) mark(id, false);
                  const next = field.value === "" ? null : field.valueAsNumber;
                  const draft = editMatrixCell(data, i, j, next);
                  if (draft !== data) update(draft);
                }} /></td>;
            })}
          </tr>)}
        </tbody>
      </table>
    </div>
    {(cellErrors > 0 || weightErrors > 0) && <p id="work-number-error" role="alert">
      {weightErrors > 0 && <>有 {weightErrors} 个权重无效，请输入 0–100 的数字。若不计分，请明确输入 0。</>}
      {cellErrors > 0 && <>有 {cellErrors} 个数值未输入完整，请补全数字或删除全部内容表示缺测。</>}
      尚未写入。排名暂用上次有效值。
    </p>}
    <p>综合排名：{result.publishedRows.map(r => r.row.name + " · " + r.weightedScore?.toFixed(3) +
      "（" + r.measured + "/" + r.possible + "）").join("、") || "暂无可参与计分的记录"}</p>
    <PublicSourceEditor data={data} update={update} mark={mark} />
  </>;
}
