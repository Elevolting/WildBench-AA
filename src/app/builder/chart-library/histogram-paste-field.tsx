import { useMemo, useRef, useState } from "react";
import { NativePasteDraftActions, nativePasteDraftPlan } from "./native-paste-draft-actions";
import { parseHistogramPaste } from "../../../shared/charts/histogram-paste";
import type { HistogramChartSpec } from "../../../shared/charts/chart-spec";
import fieldStyles from "../editor-fields.module.css";

export function HistogramPasteField({ count, apply, onPending }: {
  count: number;
  apply: (rows: HistogramChartSpec["rows"], append: boolean) => void;
  onPending: (pending: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const preview = useMemo(() => {
    if (!text) return {};
    try { return { rows: parseHistogramPaste(text) }; }
    catch (e) { return { issue: e instanceof Error ? e.message : "粘贴数据有误。" }; }
  }, [text]);
  const plan = nativePasteDraftPlan(preview.rows, count);
  function consume(append: boolean) {
    const rows = plan.draftRows(append);
    if (!rows) return;
    apply(rows, append);
    field.current?.setCustomValidity(""); onPending(false); setText("");
    setNote("已" + (append ? "追加 " : "替换为 ") + rows.length + " 条原观测，仍是编辑草稿。");
  }
  return <fieldset className={fieldStyles.editorSection}><legend>从表格粘贴原观测</legend>
    <label className={fieldStyles.field}>名称、厂商、原值（三列，Tab 分隔）
      <textarea ref={field} rows={3} value={text}
        placeholder={"名称\t厂商\t原值\n观测甲\t合成\t0"}
        onChange={event => {
          const next = event.currentTarget.value;
          event.currentTarget.setCustomValidity(next ? "请先将粘贴预览追加或替换到草稿，或清空文本。" : "");
          setText(next); setNote(""); onPending(!!next);
        }} />
    </label>
    <p>可带上方表头。有效零填 0，缺测保留空单元格。同名行分别保留。先追加或替换到草稿；取消不改作品，再按原流程应用和保存。</p>
    {preview.issue && <p role="alert">{preview.issue}</p>}
    {preview.rows && <p>待写入 {preview.rows.length} 条；含有效零 {preview.rows.filter(r => r.value === 0).length} 条，
      缺测 {preview.rows.filter(r => r.value === null).length} 条。现有 {count} 条原观测。</p>}
    <NativePasteDraftActions plan={plan} consume={consume} />
    {note && <p role="status">{note}</p>}
  </fieldset>;
}
