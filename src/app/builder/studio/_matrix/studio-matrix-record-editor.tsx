import { participantCaption, participantLabelScope, participantSearch } from "../../../../shared/participant-display";
import { useRef, useState } from "react";
import { parseMatrixCellEdit } from "../../../../shared/matrix-import";
import { mergeMatrixRow } from "./matrix-edits";
import { captureMatrixRecord, currentMatrixRecord, matrixRecordKey } from "./matrix-record-lease";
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
  const { currentDraft, slotGeneration, saved: { draft: rendered } } = session;
  const {spec}=rendered;
  const [lease,setLease]=useState(()=>captureMatrixRecord(rendered,0,slotGeneration.current));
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
    const row = lease.row;
    if (!changed(form)) return true;
    const fields = new FormData(form);
    const name = String(fields.get("name") ?? "").trim();
    const provider = String(fields.get("provider") ?? "").trim();
    if (!form.reportValidity() || !name || !provider) {
      setCapsuleStatus("请检查名称、厂商和分数，或放弃本行修改后继续。");
      return false;
    }
    const values: (number | null | undefined)[] = [];
    for (const [index, measure] of lease.measures.entries()) {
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
      const latest = currentMatrixRecord(lease,current,slotGeneration.current);
      if (!latest) {
        setCapsuleStatus("原行、指标或当前工作已变化。未保存、未修改其他行；输入仍在此处。请核对后放弃本行修改并重新选择。");
        return false;
      }
      const patch = mergeMatrixRow(latest, name === row.name ? undefined : name,
        provider === row.provider ? undefined : provider, values);
      const generation = slotGeneration.current;
      const saved = await updateRow(lease.index, patch);
      if (slotGeneration.current !== generation) return false;
      if(saved){const after=currentDraft();if(after.spec.rows[lease.index]&&matrixRecordKey(after,lease.index)===lease.key)setLease(captureMatrixRecord(after,lease.index,generation));}
      setDirty(!saved);
      setCapsuleStatus(saved ? "已保存" : "保存未成功，修改仍在此处。可重试，或放弃本行修改后继续。");
      return saved;
    } finally {
      capsuleSavingRef.current = false;
      setCapsuleSaving(false);
    }
  }

  async function selectCapsuleRow(key: string) {
    if(key===lease.key||!await saveCapsuleRow())return;
    const current=currentDraft(),next=current.spec.rows.findIndex((_,i)=>matrixRecordKey(current,i)===key);
    if(next<0){setCapsuleStatus("所选模型行已变化，请重新选择。");return;}
    setDirty(false);setCapsuleStatus("");setLease(captureMatrixRecord(current,next,slotGeneration.current));
  }

  return <ModelCapsuleEditor idPrefix={matrixCapsulePrefix} title="编辑模型 / Agent"
    models={participantLabelScope(spec.rows).map((row, index) => ({ key: matrixRecordKey(rendered,index), name: row.name, provider: row.provider,
      ...(row.participant?{participantCaption:participantCaption(row),keywords:participantSearch(row)}:{}) }))}
    selectedKey={lease.key} onSelect={selectCapsuleRow}
    onClose={onClose} onBeforeClose={saveCapsuleRow} canCancel={canCancel} closeDisabled={capsuleSaving}>
    <MatrixCapsuleFields key={lease.key} row={lease.row} measures={lease.measures}
      formRef={capsuleFormRef} onSave={saveCapsuleRow} saving={capsuleSaving} status={capsuleStatus} onChange={onChange} />
  </ModelCapsuleEditor>;
}
