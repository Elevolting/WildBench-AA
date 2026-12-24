import { type KeyboardEvent, type Ref, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import type { ChartMeasure, MetricRow, ValueFormat } from "../../../../shared/charts/chart-spec";
import { parseMatrixCellEdit } from "../../../../shared/matrix-import";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { createUseCaseEnterGuard } from "../../_catalog/description-enter";
import { ProviderCapsuleField } from "../../provider-capsule-picker";
import styles from "../../builder.module.css";
import fieldStyles from "../../editor-fields.module.css";

function editKey(event: KeyboardEvent<HTMLInputElement>, cancel: () => void) {
  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
  if (event.key === "Enter") {
    event.preventDefault();
    event.currentTarget.blur();
  }
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    cancel();
  }
}

export function MatrixProviderInput({ index, identity, value, onCommit }: {
  identity: string;
  index: number;
  value: string;
  onCommit: (provider: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  useUnsavedWarning(draft !== null && draft !== value);
  return <ProviderCapsuleField id={`studio-matrix-provider-${index}`}
    ariaLabel={`第 ${index + 1} 行厂商 · ${identity}`} value={draft ?? value} required maxLength={60} compact
    onChange={setDraft} onKeyDown={event => editKey(event, () => setDraft(null))}
    onCommit={text => {
      setDraft(null);
      if (text.trim() !== value) onCommit(text.trim());
    }} />;
}

export function MatrixTextInput({ id, label, maxLength, value, onCommit }: {
  id: string;
  label: string;
  maxLength: number;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  useUnsavedWarning(draft !== null && draft !== value);
  return (
    <input
      id={id}
      aria-label={label}
      type="text"
      maxLength={maxLength}
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={event => editKey(event, () => setDraft(null))}
      onBlur={() => {
        if (draft === null) return;
        setDraft(null);
        if (draft.trim() !== value) onCommit(draft.trim());
      }}
    />
  );
}

export function MatrixCellInput({
  id,
  label,
  value,
  format,
  partial,
  onNavigate,
  onCommit,
}: {
  id: string;
  label: string;
  value: number | null | undefined;
  format: ValueFormat;
  partial?: {
    text: string | null;
    issue: string;
    edit: (text: string) => void;
    cancel: (text: string) => void;
    blur: (text: string, parse: () => number | null) => Promise<void>;
  };
  onNavigate?: (input: HTMLInputElement, rowDelta: number, columnDelta: number) => boolean;
  onCommit: (next: number | null) => void;
}) {
  const normalized = value === undefined ? null : value;
  const [local, setDraft] = useState<string | null>(null);
  const [localIssue, setIssue] = useState("");
  const draft = partial ? partial.text : local;
  const issue = partial ? partial.issue : localIssue;
  const issueId = `${id}-issue`;
  const storedText = normalized === null ? "" : String(normalized);
  useUnsavedWarning(draft !== null && draft !== storedText);

  return <>
    <input
      id={id}
      aria-label={label}
      type="text"
      inputMode="decimal"
      value={draft ?? storedText}
      placeholder="—"
      aria-invalid={issue ? true : undefined}
      aria-describedby={issue ? issueId : undefined}
      onChange={event => {
        if (partial) partial.edit(event.currentTarget.value);
        else { setDraft(event.target.value); setIssue(""); }
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
        const input = event.currentTarget;
        if (onNavigate && !event.altKey && !event.metaKey && !event.ctrlKey) {
          let step: [number, number] | undefined;
          if (!event.shiftKey && event.key === "Enter") step = [1, 0];
          if (event.key === "Tab") step = [0, event.shiftKey ? -1 : 1];
          // Leave native caret and text selection alone while typing.
          if (!event.shiftKey && draft === null && input.selectionStart === input.selectionEnd) {
            if (event.key === "ArrowUp") step = [-1, 0];
            if (event.key === "ArrowDown") step = [1, 0];
            if (event.key === "ArrowLeft" && input.selectionStart === 0) step = [0, -1];
            if (event.key === "ArrowRight" && input.selectionEnd === input.value.length) step = [0, 1];
          }
          if (step) {
            if (event.key === "Enter" && event.repeat) {
              event.preventDefault();
              return;
            }
            if (onNavigate(input, ...step)) {
              event.preventDefault();
              return;
            }
          }
        }
        editKey(event, () => {
          if (partial) partial.cancel(input.value);
          else { setDraft(null); setIssue(""); }
        });
      }}
      onBlur={event => {
        if (partial) {
          const text = event.currentTarget.value;
          void partial.blur(text, () => parseMatrixCellEdit(text, format));
          return;
        }
        if (draft === null) return;
        setDraft(null);
        let parsed: number | null;
        try {
          parsed = parseMatrixCellEdit(draft, format);
        } catch (error) {
          setIssue(`旧值已保留。${error instanceof Error ? error.message : String(error)}`);
          return;
        }
        if (parsed !== normalized) onCommit(parsed);
      }}
    />
    {partial ? (
      <span style={{ display: "block", position: "relative", blockSize: "1.5em" }}>
        {issue && <small id={issueId} role="alert" title={issue}
          style={{ position: "absolute", inset: 0, lineHeight: 1.5, color: "var(--ui-danger)", whiteSpace: "nowrap" }}>
          <span aria-hidden="true">未保存</span>
          <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" }}>{issue}</span>
        </small>}
      </span>
    ) : issue && <small id={issueId} className={fieldStyles.matrixCellIssue} role="alert">{issue}</small>}
  </>;
}

export function MatrixColorInput({ rowIndex, name, color, baseColor, hasOverride, onCommit }: {
  rowIndex: number;
  name: string;
  color: string;
  baseColor: string;
  hasOverride: boolean;
  onCommit: (next: string | null) => Promise<boolean>;
}) {
  const [pending, setPending] = useState<{ value: string | null } | null>(null);
  const latest = useRef<typeof pending>(null);

  async function commit(value: string | null) {
    if (latest.current?.value === value) return;
    const edit = { value };
    latest.current = edit;
    setPending(edit);
    try {
      await onCommit(value);
    } finally {
      if (latest.current === edit) {
        latest.current = null;
        setPending(null);
      }
    }
  }

  return <>
    <input type="color" id={`studio-matrix-color-${rowIndex}`} aria-label={`${name} 自定义颜色`}
      value={pending === null ? color : pending.value ?? baseColor}
      onInput={event => { void commit(event.currentTarget.value); }} style={{ width: 32, padding: 1 }} />
    {(pending === null ? hasOverride : pending.value !== null) && (
      <button type="button" id={`studio-matrix-color-reset-${rowIndex}`} className={styles.chipBtn}
        aria-label={`重置 ${name} 颜色`} onClick={() => { void commit(null); }}><RotateCcw size={12} /></button>
    )}
  </>;
}

export const matrixCapsulePrefix = "studio-matrix-capsules";

// The provider field also contains a picker with its own search and keys.
function isProviderName(target: EventTarget): target is HTMLInputElement {
  return target instanceof HTMLInputElement && target.id === `${matrixCapsulePrefix}-provider` &&
    target.name === "provider" && target.type === "text" && target.form?.id === `${matrixCapsulePrefix}-record`;
}

export function MatrixCapsuleFields({ row, measures, formRef, saving, status, onSave, onChange }: {
  row: MetricRow;
  measures: readonly ChartMeasure[];
  formRef: Ref<HTMLFormElement>;
  saving: boolean;
  status: string;
  onSave: () => Promise<boolean>;
  onChange: () => void;
}) {
  const nameEnter = useRef(createUseCaseEnterGuard<Element>());
  return <form ref={formRef} id={`${matrixCapsulePrefix}-record`} className={fieldStyles.editorSection}
    onSubmit={event => {
      event.preventDefault();
      if (!nameEnter.current.blocksSave(document.activeElement)) void onSave();
    }} onChange={onChange} onReset={() => queueMicrotask(onChange)}>
    <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <div className={fieldStyles.metaGrid}>
        <label className={fieldStyles.field}>模型 / Agent 名称
          <input id={`${matrixCapsulePrefix}-name`} name="name" required maxLength={120} defaultValue={row.name}
            onCompositionStart={event => nameEnter.current.start(event.currentTarget)}
            onCompositionEnd={() => nameEnter.current.end()}
            onKeyDown={event => {
              if (nameEnter.current.down(event.currentTarget, event.nativeEvent)) event.preventDefault();
            }}
            onKeyUp={event => nameEnter.current.up(event.nativeEvent)}
            onBlur={() => nameEnter.current.blur()} />
        </label>
        <div className={fieldStyles.field}
          onCompositionStart={event => { if (isProviderName(event.target)) nameEnter.current.start(event.target); }}
          onCompositionEnd={event => { if (isProviderName(event.target)) nameEnter.current.end(); }}
          onKeyDown={event => {
            if (isProviderName(event.target) && nameEnter.current.down(event.target, event.nativeEvent)) event.preventDefault();
          }}
          onKeyUp={event => { if (isProviderName(event.target)) nameEnter.current.up(event.nativeEvent); }}
          onBlur={event => { if (isProviderName(event.target)) nameEnter.current.blur(); }}>
          <label htmlFor={`${matrixCapsulePrefix}-provider`}>厂商</label>
          <ProviderCapsuleField id={`${matrixCapsulePrefix}-provider`} name="provider" required maxLength={60}
            defaultValue={row.provider} disabled={saving} onChange={onChange} />
        </div>
        {measures.map((measure, index) => {
          const date = measure.format === "date";
          const value = row.values[index];
          return <label key={index} className={fieldStyles.field}>{measure.label}
            <input id={`${matrixCapsulePrefix}-score-${index}`} name={`score-${index}`} type={date ? "date" : "number"}
              step={date ? undefined : "any"} placeholder="未测"
              defaultValue={value == null ? "" : date ? new Date(value).toISOString().split("T")[0] : value} />
          </label>;
        })}
      </div>
      <div className={fieldStyles.toolRow}>
        <button id={`${matrixCapsulePrefix}-save`} className={styles.presetApplyBtn} type="submit"
          onPointerDown={() => nameEnter.current.pointer()}
          onClick={event => {
            if (event.detail > 0) nameEnter.current.pointer();
            else if (nameEnter.current.blocksSave(document.activeElement)) event.preventDefault();
          }}>
          {saving ? "保存中…" : "保存此模型"}
        </button>
        <button id={`${matrixCapsulePrefix}-discard`} className={styles.chipBtn} type="reset">放弃本行修改</button>
        {status && <small id={`${matrixCapsulePrefix}-status`} role="status">{status}</small>}
      </div>
    </fieldset>
  </form>;
}
