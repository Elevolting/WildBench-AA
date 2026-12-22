import { MatrixCellInput } from "./studio-matrix-inputs";
import type { MatrixDraft } from "../../matrix-store";
import paint from "./studio-interval-matrix.module.css";

const fields = [
  ["low", "下界"], ["value", "主值"], ["high", "上界"], ["samples", "样本数"],
] as const;
type Role = typeof fields[number][0];

interface IntervalEditor {
  blocked: boolean;
  write: (rowId: string, columnId: string, value: number | null) => void;
}

/** The saved table and actual image share this role/row mapping; positions are presentation only. */
export function StudioIntervalMatrixView({ draft, editor }: { draft: MatrixDraft; editor?: IntervalEditor }) {
  const transfer = draft.intervalTransfer;
  if (!transfer || !draft.columnIds || !draft.rowIds) return null;
  const ranks = new Map(transfer.rankRanges.map(row => [row.rowId, row.text]));
  const columns = fields.map(([role, label]) => {
    const id = transfer.columnIds[role], index = draft.columnIds!.indexOf(id);
    return { role, label, id, index, format: draft.spec.measures[index].format };
  });
  const rows = draft.spec.rows.flatMap((row, i) => editor || !row.hidden ? [{ row, id: draft.rowIds![i], position: i + 1 }] : []);
  const source = transfer.sourceMeasure;
  function cellId(row: number, role: Role) { return "studio-interval-cell-" + row + "-" + role; }
  return <div className={paint.panel} data-studio-interval-view={editor ? "edit" : "preview"}>
    {!editor && <h2>{draft.spec.title}</h2>}
    <p><strong>原指标：</strong>{source.label} · {source.unit ?? "单位未注明"} · {source.better === "lower" ? "越低越好" : "越高越好"}
      {" · "}{source.scale === "log" ? "对数轴" : "线性轴"} · {source.reversed ? "反向" : "正向"}</p>
    {!editor && <><p>{draft.spec.description}</p><p>来源：{draft.spec.source}</p></>}
    <p>原名次区间来自原记录，编辑原值不会重新排名。样本数的 0 是实值，— 表示缺测。</p>
    {editor && <p>只编辑四列原值。下界 ≤ 主值 ≤ 上界；只有样本数可留空。原名次与行身份不可改绑。</p>}
    <fieldset className={paint.fields} disabled={editor?.blocked} aria-label={editor ? "区间原值编辑" : "区间原值预览"}>
      {rows.map(({ row, id, position }) => <article key={id} className={paint.record}>
        <p><strong>{row.name}</strong> · {row.provider} · {row.sourceObservation === undefined
          ? "当前第 " + position + " 行" : "来源记录第 " + row.sourceObservation + " 条"}{row.hidden && " · 已隐藏"}</p>
        <p>原名次区间：<strong data-studio-original-rank="">{ranks.get(id)}</strong></p>
        <div className={paint.values}>
          {columns.map(column => {
            const value = row.values[column.index];
            return <div key={column.id} className={paint.value}>
              {editor ? <>
                <label htmlFor={cellId(position, column.role)}>{column.label}</label>
                <MatrixCellInput id={cellId(position, column.role)}
                  label={"第 " + position + " 行 " + row.name + " · " + column.label} format={column.format}
                  value={value} onCommit={newValue => editor.write(id, column.id, newValue)}
                  onNavigate={(input, dy, dx) => {
                    const next = columns[columns.indexOf(column) + dx];
                    if (!next) return false;
                    const target = input.ownerDocument.getElementById(cellId(position + dy, next.role));
                    if (!(target instanceof HTMLInputElement) || target.disabled) return false;
                    target.focus(); return input.ownerDocument.activeElement === target;
                  }} />
              </> : <><span>{column.label}</span><strong data-studio-interval-value={column.role}>{value === null ? "—" : String(value)}</strong></>}
            </div>;
          })}
        </div>
      </article>)}
    </fieldset>
    {!rows.length && <p>暂无可见区间记录。</p>}
  </div>;
}
