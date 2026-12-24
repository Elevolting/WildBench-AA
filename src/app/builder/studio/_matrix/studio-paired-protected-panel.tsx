"use client";

import { useEffect, useId, useRef, useState } from "react";
import { readProtectedPairedMatrix, serializeProtectedPairedMatrix,
  type ProtectedPairedMatrix } from "../../../../shared/charts/paired-matrix-copy";
import { pairedInputText, pairedPanelLayout, preparePairedPanelEdit, stagePairedInput,
  type PairedEditResult, type PairedInputs } from "./studio-paired-panel-model";
import styles from "../../builder.module.css";
import paint from "./studio-paired-protected-panel.module.css";

type InvalidEdit = Extract<PairedEditResult, { kind: "invalid" }>;
const formats = { date: "日期", number: "数值", usd: "美元格式", percent: "百分比格式" } as const;

/** Isolated panel only. A caller must mount per acknowledged work/revision
 * and use its dedicated transport/receipt before returning true to onApply.
 */
export function StudioPairedProtectedPanel({ initial, onApply, onDraftChange }: {
  initial: ProtectedPairedMatrix;
  onApply: (next: ProtectedPairedMatrix) => Promise<boolean>;
  onDraftChange?: (dirty: boolean) => void;
}) {
  const [snapshot, setSnapshot] = useState(() => readProtectedPairedMatrix(serializeProtectedPairedMatrix(initial)));
  const [inputs, setInputs] = useState<PairedInputs>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<InvalidEdit | null>(null);
  const [report, setReport] = useState("");
  const attempt = useRef<symbol | null>(null);
  const latestInputs = useRef(inputs);
  const instructions = useId(), notice = useId();
  useEffect(() => () => { attempt.current = null; }, []);

  function setDraft(next: PairedInputs) {
    latestInputs.current = next;
    onDraftChange?.(next.size > 0);
    setInputs(next);
  }

  function change(rowId: string, columnId: string, raw: string, original: number | null) {
    if (attempt.current) return;
    setDraft(stagePairedInput(latestInputs.current, rowId, columnId, raw, original));
    setIssue(null);
    setReport("");
  }

  function cancel() {
    if (attempt.current) return;
    setDraft(new Map());
    setIssue(null);
    setReport("已取消修改，未发起保存。");
  }

  async function apply() {
    if (attempt.current || !latestInputs.current.size) return;
    const id = Symbol();
    attempt.current = id;
    setBusy(true);
    setIssue(null);
    setReport("");
    try {
      const result = preparePairedPanelEdit(snapshot, latestInputs.current);
      if (result.kind === "invalid") setIssue(result);
      else if (result.kind === "unchanged") setReport("配对原值没有变化，未保存。");
      else {
        const confirmed = await onApply(structuredClone(result.next)).catch(() => false);
        if (attempt.current !== id) return;
        if (confirmed) {
          setSnapshot(result.next);
          setDraft(new Map());
          setReport("已确认保存配对原值。");
        } else setIssue({ kind: "invalid", message: "未能确认保存，待改原值已保留。请核对作品版本后再试。" });
      }
    } catch (error) {
      if (attempt.current === id) setIssue({ kind: "invalid", message: error instanceof Error ? error.message : String(error) });
    } finally {
      if (attempt.current === id) {
        attempt.current = null;
        setBusy(false);
      }
    }
  }

  const { rows, sides } = pairedPanelLayout(snapshot);
  return <section className={paint.panel} aria-label="受保护配对原值编辑" aria-busy={busy} data-export-exclude="true">
    <header>
      <h3>编辑配对原值</h3>
      <p id={instructions}>按原单位填写数值，不附单位符号。不换算、不计算差值；填 0 是原数，留空表示缺测。</p>
      <p>比较口径：<strong>{sides[0].measure.comparisonGroup}</strong></p>
      <p>原作者说明（只读）：<span className={paint.author}>{snapshot.privateOrigin.header.description}</span></p>
    </header>
    <div className={paint.sides} aria-label="原左右端指标">
      {sides.map(side => <div key={side.columnId}>
        <strong>{side.label}：{side.measure.label}</strong>
        <p>{side.measure.unit} · {formats[side.measure.format]} · 线性尺度 ·
          {side.measure.better === "lower" ? "越低越好" : "越高越好"} · {side.measure.reversed ? "反向轴" : "正向轴"}</p>
      </div>)}
    </div>
    {rows.map(({ id, row, origin }, i) => <fieldset key={id} disabled={busy} className={paint.record}>
      <legend>第 {i + 1} 行 · {row.name} · {row.provider} · {row.group}</legend>
      <p>原图库第 {origin.sourceIndex + 1} 条{row.sourceObservation === undefined ? "" : ` · 原观测号 ${row.sourceObservation}`}</p>
      <div className={paint.sides}>
        {sides.map(side => {
          const invalid = issue?.rowId === id && issue.columnId === side.columnId;
          const original = row.values[side.index];
          return <label key={side.columnId}>{side.label}（{side.measure.unit}）
            <input type="text" inputMode="decimal" value={inputs.get(id)?.get(side.columnId) ?? pairedInputText(original)}
              placeholder="缺测" aria-label={`第 ${i + 1} 行 ${side.label}`} aria-invalid={invalid || undefined}
              aria-describedby={invalid ? `${instructions} ${notice}` : instructions}
              onChange={event => change(id, side.columnId, event.currentTarget.value, original)} />
          </label>;
        })}
      </div>
    </fieldset>)}
    {issue && <p id={notice} role="alert" className={styles.error}>{issue.message}</p>}
    {report && <p role="status">{report}</p>}
    <div className={paint.actions}>
      <button type="button" className={styles.chipBtn} disabled={busy || !inputs.size} onClick={cancel}>取消修改</button>
      <button type="button" className={styles.presetApplyBtn} disabled={busy || !inputs.size} onClick={() => void apply()}>
        {busy ? "正在核对保存…" : "保存配对原值"}
      </button>
    </div>
  </section>;
}
