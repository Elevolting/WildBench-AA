"use client";

import { useEffect, useRef, useState } from "react";
import { paintValue } from "../../../shared/figure-style";
import type { ChartAppearance } from "../../../shared/charts/chart-document";
import { boxStatisticColumns } from "../../../shared/charts/box-columns";
import { readProtectedBoxDocument, serializeProtectedBoxDocument, type ProtectedBoxDocument } from "../../../shared/charts/protected-box-document";
import type { BoxRow } from "./chart-spec";
import { NumericTextInput } from "./chart-edit-inputs";
import { chartBackground } from "./chart-surface";
import builderStyles from "../builder.module.css";
import styles from "./library.module.css";

const skins = {
  aa: "AA 经典白", dark: "极客暗黑", warm: "暖纸编辑", academic: "学术极简",
} as const satisfies Record<ChartAppearance["theme"], string>;

type Row = ProtectedBoxDocument["document"]["spec"]["rows"][number];

function moveRow(rows: readonly Row[], targetRowId: string, offset: -1 | 1): Row[] {
  const index = rows.findIndex(row => row.targetRowId === targetRowId);
  const next = [...rows];
  const destination = index + offset;
  if (index < 0 || destination < 0 || destination >= rows.length) return next;
  [next[index], next[destination]] = [next[destination], next[index]];
  return next;
}

/** A protected chart is independently editable without re-binding its rows.
 * Parent must commit against the captured work revision and remount only
 * after explicit cancellation or a confirmed write. */
export function ProtectedBoxEditor({ initial, onApply, onClose, onDraftChange }: {
  initial: ProtectedBoxDocument;
  onApply: (draft: ProtectedBoxDocument) => Promise<boolean>;
  onClose: () => void;
  onDraftChange?: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const active = useRef(false);
  const section = useRef<HTMLElement>(null);
  const [invalidInput, setInvalidInput] = useState(false);
  const { spec, appearance } = draft.document;
  const frameColor = appearance.figureStyle?.frame?.background;
  const inheritsSkin = (!frameColor || frameColor === "auto") && !paintValue(appearance.figureStyle, "background");
  const statistics = boxStatisticColumns(spec.whiskerPercentiles);
  const original = initial.document.spec;
  const dirty = invalidInput || appearance.theme !== initial.document.appearance.theme || spec.title !== original.title ||
    spec.rows.length !== original.rows.length || spec.rows.some((row, index) => {
      const prior = original.rows[index];
      return !prior || row.targetRowId !== prior.targetRowId ||
        statistics.some(column => !Object.is(row.value[column.key], prior.value[column.key]));
    });
  useEffect(() => { onDraftChange?.(dirty); }, [dirty, onDraftChange]);

  function changeSpec(next: Partial<typeof spec>) {
    setIssue("");
    setDraft(current => ({ ...current, document: {
      ...current.document, spec: { ...current.document.spec, ...next },
    } }));
  }

  function changeSkin(value: string) {
    if (!inheritsSkin || !Object.hasOwn(skins, value)) return;
    const theme = value as ChartAppearance["theme"];
    setIssue("");
    // Start with the private draft, not the public rendering projection.
    // An inherited registered unit, older frame, or authored paint is not a new edit.
    setDraft(current => ({ ...current, document: {
      ...current.document, appearance: { ...current.document.appearance, theme },
    } }));
  }

  function changeNumber(targetRowId: string, key: keyof Pick<BoxRow, "low" | "q1" | "median" | "q3" | "high">, value: number | null) {
    setIssue("");
    setDraft(current => ({ ...current, document: { ...current.document, spec: {
      ...current.document.spec, rows: current.document.spec.rows.map(row => row.targetRowId === targetRowId
        ? { ...row, value: { ...row.value, [key]: value ?? Number.NaN } } : row),
    } } }));
  }

  function changeOrder(targetRowId: string, offset: -1 | 1) {
    setIssue("");
    setDraft(current => ({ ...current, document: { ...current.document, spec: {
      ...current.document.spec, rows: moveRow(current.document.spec.rows, targetRowId, offset),
    } } }));
  }

  async function apply() {
    if (active.current) return;
    // NumericTextInput retains the last legal data value when visible text is
    // invalid. Validate form controls before disabling them or saving that value.
    const invalid = section.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input:invalid, textarea:invalid");
    if (invalid) {
      setInvalidInput(true);
      setIssue(invalid.validationMessage || "请先修正无效的输入。");
      invalid.reportValidity();
      return;
    }
    active.current = true;
    setBusy(true); setIssue("");
    try {
      const valid = readProtectedBoxDocument(serializeProtectedBoxDocument(draft));
      if (await onApply(valid)) onClose();
      else setIssue("未能确认保存，请核对原图版本后重试。");
    } catch (error) {
      setIssue(error instanceof Error ? error.message : String(error));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  const origins = new Map(draft.privateOrigin.rows.map(row => [row.targetRowId, row]));
  return <section ref={section} className={builderStyles.editorSection} data-export-exclude="true" aria-label="受保护箱线图编辑"
    onChange={() => setInvalidInput(Boolean(section.current?.querySelector("input:invalid, textarea:invalid")))}>
    <h3>编辑箱线五数</h3>
    <p className={styles.editableCopySourceMetric}>原轴：<strong>{spec.measure.label}</strong> · {spec.measure.unit ?? "单位未登记"} ·
      {spec.measure.better === "lower" ? "越低越好" : "越高越好"}。{statistics.map(column => column.label).join(" · ")}</p>
    <p>五数可编辑，支持移行；来源与尾须口径保留。当前不能新增或删除来源行，也不能用高级 JSON 覆盖绑定。原矩阵不受修改影响。</p>
    <fieldset disabled={busy} className={builderStyles.editorSection}>
      <label className={builderStyles.field}>标题
        <input maxLength={100} value={spec.title} onChange={event => changeSpec({ title: event.target.value })} />
      </label>
      <label className={builderStyles.field}>图卡皮肤
        <select id="protected-box-skin" value={appearance.theme} disabled={!inheritsSkin}
          aria-describedby="protected-box-skin-note" onChange={event => changeSkin(event.currentTarget.value)}>
          {Object.entries(skins).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <p id="protected-box-skin-note">
        <span aria-hidden="true" style={{ display: "inline-block", width: 16, height: 16, marginInlineEnd: 6,
          verticalAlign: "middle", border: "1px solid var(--line)", backgroundColor: chartBackground(appearance) }} />
        {inheritsSkin ? "底色预览。应用后才更新图表。" : "当前底色由已有外框或样式指定，保留原设置。"}
      </p>
      <label className={builderStyles.field}>原作者说明（保留）
        <textarea value={spec.description} readOnly />
      </label>
      <div className={builderStyles.editorTableWrap}>
        <table className={builderStyles.editorTable} aria-label="受保护箱线五数">
          <thead><tr><th scope="col">名称 / 厂商</th>{statistics.map(column => <th key={column.key} scope="col">{column.label}</th>)}
            <th scope="col">行顺序</th></tr></thead>
          <tbody>{spec.rows.map((row, index) => {
            const prior = origins.get(row.targetRowId);
            const rowLabel = prior?.sourceObservation === undefined ? "原记录序号未登记" : `来源记录 ${prior.sourceObservation}`;
            return <tr key={row.targetRowId}>
              <th scope="row">{row.value.name} · {row.value.provider}<small>{rowLabel}</small></th>
              {statistics.map(column => <td key={column.key}>
                <NumericTextInput label={`第 ${index + 1} 行 ${column.label}`} format={spec.measure.format}
                  value={row.value[column.key]} onChange={value => changeNumber(row.targetRowId, column.key, value)} />
              </td>)}
              <td><button type="button" className={builderStyles.chipBtn} disabled={index === 0}
                aria-label={`第 ${index + 1} 行上移`} onClick={() => changeOrder(row.targetRowId, -1)}>上移</button>
                <button type="button" className={builderStyles.chipBtn} disabled={index + 1 === spec.rows.length}
                  aria-label={`第 ${index + 1} 行下移`} onClick={() => changeOrder(row.targetRowId, 1)}>下移</button>
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </fieldset>
    {issue && <p role="alert" className={builderStyles.error}>{issue}</p>}
    <div className={styles.jsonEditorActions}>
      <button type="button" className={builderStyles.chipBtn} disabled={busy} onClick={onClose}>取消</button>
      <button type="button" className={builderStyles.presetApplyBtn} disabled={busy || !dirty} onClick={() => void apply()}>
        {busy ? "正在核对保存…" : "应用到图表"}
      </button>
    </div>
  </section>;
}
