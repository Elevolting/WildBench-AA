"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ProtectedIntervalDocument } from "../../../shared/charts/protected-interval-document";
import { intervalValueFields, prepareProtectedIntervalEdit, type IntervalValueKey,
  type ProtectedIntervalEdit, type ProtectedIntervalInputs } from "./protected-interval-editor-draft";
import builderStyles from "../builder.module.css";
import styles from "./library.module.css";

type InvalidEdit = Extract<ProtectedIntervalEdit, { kind: "invalid" }>;

/** Parent must capture the work revision, commit against it, and remount only
 * after confirmed save, explicit discard or changing work. No transport here.
 */
export function ProtectedIntervalEditor({ initial, onApply, onClose, onDraftChange }: {
  initial: ProtectedIntervalDocument;
  onApply: (next: ProtectedIntervalDocument) => Promise<boolean>;
  onClose: () => void;
  onDraftChange?: (dirty: boolean) => void;
}) {
  const [edits, setEdits] = useState<ProtectedIntervalInputs>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<InvalidEdit | null>(null);
  const active = useRef(false);
  const notice = useId();
  const dirty = edits.size > 0;
  const { spec } = initial.document;
  useEffect(() => { onDraftChange?.(dirty); }, [dirty, onDraftChange]);

  function changeValue(rowId: string, key: IntervalValueKey, text: string, original: number) {
    setIssue(null);
    setEdits(current => {
      const next = new Map(current), values = { ...next.get(rowId) };
      if (text === String(original)) delete values[key];
      else values[key] = text;
      if (Object.keys(values).length) next.set(rowId, values);
      else next.delete(rowId);
      return next;
    });
  }

  async function apply() {
    if (active.current || !dirty) return;
    active.current = true;
    setBusy(true);
    setIssue(null);
    try {
      const result = prepareProtectedIntervalEdit(initial, edits);
      if (result.kind === "invalid") setIssue(result);
      else if (result.kind === "unchanged") setIssue({ kind: "invalid", message: "区间原值没有变化，未保存。" });
      else if (await onApply(result.next)) onClose();
      else setIssue({ kind: "invalid", message: "未能确认保存，请核对原图区间版本后重试。" });
    } catch (error) {
      setIssue({ kind: "invalid", message: error instanceof Error ? error.message : String(error) });
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  const origins = new Map(initial.privateOrigin.rows.map(row => [row.targetRowId, row]));
  return <section className={builderStyles.editorSection} data-export-exclude="true" aria-label="受保护区间图编辑">
    <h3>编辑区间三数</h3>
    <p className={styles.editableCopySourceMetric} style={{ overflowWrap: "anywhere" }}>
      原轴：<strong>{spec.measure.label}</strong> · {spec.measure.unit ?? "单位未登记"} ·
      {spec.measure.better === "lower" ? "越低越好" : "越高越好"} · {spec.measure.scale === "log" ? "对数尺度" : "线性尺度"} ·
      {spec.measure.reversed ? "轴向反转" : "标准轴向"}。
    </p>
    <p>只能修改下界、主值和上界。保留原名次区间、样本数、行身份和作者说明，不改原矩阵。</p>
    <label className={builderStyles.field}>原作者说明（保留）
      <textarea value={spec.description} readOnly />
    </label>
    {spec.rows.map((row, index) => {
      const origin = origins.get(row.targetRowId);
      const label = origin?.sourceObservation === undefined ? "原记录序号未登记" : `来源记录 ${origin.sourceObservation}`;
      return <fieldset key={row.targetRowId} disabled={busy} className={builderStyles.editorSection} style={{ minWidth: 0 }}>
        <legend style={{ overflowWrap: "anywhere" }}>第 {index + 1} 行 · {row.value.name} · {row.value.provider} · {label}</legend>
        <p style={{ overflowWrap: "anywhere" }}>原名次区间：{origin?.originalRankRange} ·
          样本数：{row.value.samples === null ? "缺测" : row.value.samples}</p>
        {intervalValueFields.map(({ key, label }) => {
          const invalid = issue?.rowId === row.targetRowId && (issue.field === undefined || issue.field === key);
          return <label className={builderStyles.field} key={key}>{label}
            <input type="text" inputMode="decimal" aria-label={`第 ${index + 1} 行 ${label}`}
              aria-invalid={invalid || undefined} aria-describedby={invalid ? notice : undefined}
              value={edits.get(row.targetRowId)?.[key] ?? String(row.value[key])}
              onChange={event => changeValue(row.targetRowId, key, event.currentTarget.value, row.value[key])} />
          </label>;
        })}
      </fieldset>;
    })}
    {issue && <p role="alert" id={notice} className={builderStyles.error}>{issue.message}</p>}
    <div className={styles.jsonEditorActions}>
      <button type="button" className={builderStyles.chipBtn} disabled={busy} onClick={onClose}>取消</button>
      <button type="button" className={builderStyles.presetApplyBtn} disabled={busy || !dirty} onClick={() => void apply()}>
        {busy ? "正在核对保存…" : "应用到图表"}
      </button>
    </div>
  </section>;
}
