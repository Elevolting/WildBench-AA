import { useMemo, useRef, useState } from "react";
import { NativePasteDraftActions, nativePasteDraftPlan } from "./native-paste-draft-actions";
import { bandPasteAppendIssue, parseBandObservationTable, parseObservationTable, type ObservationColumn } from "../../../shared/charts/native-observation-table";
import fieldStyles from "../editor-fields.module.css";

export type ObservationPasteRow = { id: string; name: string; provider: string; values: (number | null)[]; breakBefore?:boolean };
export function NativeObservationPaste({ columns, count, bandRows, onPending, apply }: {
  columns: readonly ObservationColumn[]; count: number; bandRows?:readonly {x:number}[]; onPending: (pending: boolean) => void;
  apply: (rows: ObservationPasteRow[], append: boolean) => void;
}) {
  const [raw, setRaw] = useState(""), [info, setInfo] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const preview = useMemo(() => {
    if (!raw) return {};
    try {
      const rows=bandRows===undefined ? parseObservationTable(raw,columns) : parseBandObservationTable(raw,columns[0]?.utc===true);
      return {rows,appendIssue:bandRows ? bandPasteAppendIssue(rows,bandRows) : undefined};
    }
    catch (e) { return { issue: e instanceof Error ? e.message : "粘贴内容无效。" }; }
  }, [raw, columns, bandRows]);
  const plan = nativePasteDraftPlan(preview.rows, count, preview.appendIssue);
  function consume(append: boolean) {
    const rows = plan.draftRows(append);
    if (!rows) return;
    apply(rows, append); setRaw(""); field.current?.setCustomValidity(""); onPending(false);
    setInfo("已" + (append ? "追加 " : "替换为 ") + rows.length + " 条；仍是草稿。");
  }
  const names = ["名称", "厂商", ...columns.map(f => f.label)];
  const cells = preview.rows?.flatMap(row => row.values);
  return <fieldset className={fieldStyles.editorSection}><legend>从表格粘贴原观测</legend>
    <label className={fieldStyles.field}>{names.join("、")}（Tab 分隔）
      <textarea rows={3} value={raw} ref={field} placeholder={names.join("\t")}
        onChange={e => { const next = e.currentTarget.value;
          e.currentTarget.setCustomValidity(next ? "先追加或替换到草稿，或清空尚未应用的粘贴。" : "");
          setRaw(next); setInfo(""); onPending(!!next); }} />
    </label>
    <p>可带上方表头。0 为有效零，空单元格为缺测。先追加或替换到草稿；取消不改作品。</p>
    {bandRows!==undefined && <p>区间带可选第七列。保留完整六列表头，在末尾添加「此前断开」；每行填「是」或「否」。按 X 排序后，「是」会同时断开该行之前的中线和区间带。</p>}
    {preview.rows?.some(row=>row.breakBefore!==undefined) && <p>明确断开 {preview.rows.filter(row=>row.breakBefore).length} 条；断点不计入数值或缺测。</p>}
    {preview.issue && <p role="alert">{preview.issue}</p>}
    {preview.rows && <p>预览 {preview.rows.length} 行 · 有效零 {cells?.filter(v => v === 0).length} 格 · 缺测 {cells?.filter(v => v === null).length} 格。</p>}
    {preview.appendIssue && <p role="status">{preview.appendIssue}</p>}
    <NativePasteDraftActions plan={plan} consume={consume} />
    {info && <p role="status">{info}</p>}
  </fieldset>;
}
