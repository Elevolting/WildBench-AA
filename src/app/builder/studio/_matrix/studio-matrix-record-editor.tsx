import { useRef, useState } from "react";
import { parseMatrixCellEdit } from "../../../../shared/matrix-import";
import { mergeMatrixRow } from "./matrix-edits";
import { ModelCapsuleEditor } from "../../model-capsule-editor";
import { MatrixCapsuleFields, matrixCapsulePrefix } from "./studio-matrix-inputs";
import type { MatrixSession } from "./studio-matrix-session";
import type { MatrixEditing } from "./studio-matrix-editing";
import { useUnsavedWarning } from "../../use-unsaved-warning";

function changed(form: HTMLFormElement) {
  return Array.from(form.elements).some(field => field instanceof HTMLInputElement &&
    (field.value !== field.defaultValue || field.validity.badInput));
}

export function MatrixRecordEditor({ session, updateRow, onClose }: {
  session: MatrixSession;
  updateRow: MatrixEditing["updateRow"];
  onClose: () => void;
}) {
  const { currentDraft, slotGeneration, saved: { draft: { spec } } } = session;
  const [selectedCapsuleRow, setSelectedCapsuleRow] = useState(0);
  const capsuleFormRef = useRef<HTMLFormElement>(null);
  const capsuleSavingRef = useRef(false);
  const [capsuleSaving, setCapsuleSaving] = useState(false);
  const [capsuleStatus, setCapsuleStatus] = useState("");
  const [dirty, setDirty] = useState(false);
  useUnsavedWarning(dirty || capsuleSaving);

  function onChange() {
    const form = capsuleFormRef.current;
    setDirty(Boolean(form && changed(form)));
    setCapsuleStatus("");
  }

  function canCancel() {
    const form = capsuleFormRef.current;
    if (capsuleSavingRef.current || !form) return false;
    // An incomplete number can report "" without a change event. Conversely,
    // a saved "63.00" may still be displayed after its default becomes "63".
    const pending = Array.from(form.elements).some(field => {
      if (!(field instanceof HTMLInputElement)) return false;
      if (field.validity.badInput) return true;
      if (field.value === field.defaultValue) return false;
      if (field.type !== "number" || !field.value || !field.defaultValue || !field.validity.valid) return true;
      return !Number.isFinite(field.valueAsNumber) || field.valueAsNumber !== Number(field.defaultValue);
    });
    if (pending) {
      setDirty(true);
      setCapsuleStatus("本行尚未保存。请继续编辑，或选择“保存此模型”或“放弃本行修改”。");
    }
    return !pending;
  }

  async function saveCapsuleRow(): Promise<boolean> {
    if (capsuleSavingRef.current) return false;
    const form = capsuleFormRef.current;
    if (!form) return true;
    const row = spec.rows[selectedCapsuleRow];
    if (!row) return false;
    if (!changed(form)) return true;
    const fields = new FormData(form);
    const name = String(fields.get("name") ?? "").trim();
    const provider = String(fields.get("provider") ?? "").trim();
    if (!form.reportValidity() || !name || !provider) {
      setCapsuleStatus("请检查名称、厂商和分数，或放弃本行修改后继续。");
      return false;
    }
    const values: (number | null | undefined)[] = [];
    for (const [index, measure] of spec.measures.entries()) {
      const field = form.elements.namedItem(`score-${index}`);
      if (!(field instanceof HTMLInputElement)) throw new TypeError("模型卡缺少分数字段。");
      try {
        values.push(field.value === field.defaultValue ? undefined : parseMatrixCellEdit(field.value, measure.format));
      } catch (issue) {
        if (!(issue instanceof TypeError || issue instanceof RangeError)) throw issue;
        setCapsuleStatus(`第 ${index + 1} 列「${measure.label}」${issue.message}`);
        field.focus();
        return false;
      }
    }
    capsuleSavingRef.current = true;
    setCapsuleSaving(true);
    try {
      const current = currentDraft();
      const latest = current.spec.rows[selectedCapsuleRow];
      if (!latest || current.spec.measures !== spec.measures || current.spec.rows.length !== spec.rows.length) {
        setCapsuleStatus("对比表结构正在更新，请确认本行后重试。");
        return false;
      }
      const patch = mergeMatrixRow(latest, name === row.name ? undefined : name,
        provider === row.provider ? undefined : provider, values);
      const generation = slotGeneration.current;
      const saved = await updateRow(selectedCapsuleRow, patch);
      if (slotGeneration.current !== generation) return false;
      setDirty(!saved);
      setCapsuleStatus(saved ? "已保存" : "保存未成功，修改仍在此处。可重试，或放弃本行修改后继续。");
      return saved;
    } finally {
      capsuleSavingRef.current = false;
      setCapsuleSaving(false);
    }
  }

  async function selectCapsuleRow(key: string) {
    const next = Number(key);
    if (!spec.rows[next] || next === selectedCapsuleRow || !await saveCapsuleRow()) return;
    setDirty(false);
    setCapsuleStatus("");
    setSelectedCapsuleRow(next);
  }

  return <ModelCapsuleEditor idPrefix={matrixCapsulePrefix} title="编辑模型 / Agent"
    models={spec.rows.map((row, index) => ({ key: String(index), name: row.name, provider: row.provider }))}
    selectedKey={String(selectedCapsuleRow)} onSelect={selectCapsuleRow}
    onClose={onClose} onBeforeClose={saveCapsuleRow} canCancel={canCancel} closeDisabled={capsuleSaving}>
    <MatrixCapsuleFields key={selectedCapsuleRow} row={spec.rows[selectedCapsuleRow]} measures={spec.measures}
      formRef={capsuleFormRef} onSave={saveCapsuleRow} saving={capsuleSaving} status={capsuleStatus} onChange={onChange} />
  </ModelCapsuleEditor>;
}
