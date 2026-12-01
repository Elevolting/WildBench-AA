import { useId, useRef, useState } from "react";
import {
  formatModelLabel,
  isPresetModelEffort,
  MODEL_EFFORT_OPTIONS,
  MODEL_LABEL_MAX_LENGTH,
  splitModelLabel,
} from "./model-label";
import styles from "./builder.module.css";

const editCustomEffort = ":custom";
const currentCustomEffort = ":current";

export function ModelLabelEditor({
  value,
  rowNumber,
  nameTestId,
  effortTestId,
  customEfforts,
  onCommit,
}: {
  value: string;
  rowNumber: number;
  nameTestId: string;
  effortTestId: string;
  customEfforts?: readonly string[];
  onCommit: (value: string) => void;
}) {
  const { name, effort } = splitModelLabel(value);
  const [draft, setDraft] = useState<string | null>(null);
  const [customDraft, setCustomDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const effortSelect = useRef<HTMLSelectElement>(null);
  const errorId = useId();
  const displayedName = draft ?? name;
  const currentIsCustom = Boolean(effort) && !isPresetModelEffort(effort);
  const choices = MODEL_EFFORT_OPTIONS.map((option) =>
    option.toLowerCase() === effort.toLowerCase().replace(/\s*[,，]\s*/g, ", ") ? effort : option);
  const reusableEfforts = (customEfforts ?? []).filter((option) => option !== effort);

  function commit(nextName: string, nextEffort: string) {
    const normalizedName = nextName.trim();
    const nextValue = formatModelLabel(normalizedName, normalizedName ? nextEffort : "");
    if (nextValue.length > MODEL_LABEL_MAX_LENGTH) {
      setError(`模型名称和档位合计最多 ${MODEL_LABEL_MAX_LENGTH} 个字符。`);
      return false;
    }
    if ((normalizedName !== name || nextEffort !== effort) && nextValue !== value) onCommit(nextValue);
    setDraft(null);
    setError("");
    return true;
  }

  function closeCustomEditor() {
    effortSelect.current?.focus();
    setCustomDraft(null);
    setError("");
  }

  function saveCustomEffort() {
    if (customDraft === null) return;
    const nextEffort = customDraft.trim();
    if (nextEffort && !displayedName.trim()) {
      setError("请填写模型名称。");
      return;
    }
    if (/[\r\n\u2028\u2029]/u.test(nextEffort)) {
      setError("自定义档位须为单行文字。");
      return;
    }
    if (commit(displayedName, nextEffort)) closeCustomEditor();
  }

  return (
    <div
      className={styles.modelLabelEditor}
      onBlur={(event) => {
        if (customDraft !== null || event.currentTarget.contains(event.relatedTarget)) return;
        if (draft !== null) commit(draft, effort);
      }}
    >
      <textarea
        rows={1}
        className={styles.modelLabelName}
        aria-label={`第 ${rowNumber} 行模型名称`}
        aria-describedby={error && customDraft === null ? errorId : undefined}
        data-testid={nameTestId}
        value={displayedName}
        placeholder="模型名称"
        onChange={(event) => {
          setDraft(event.currentTarget.value.replace(/[\r\n]+/g, " "));
          setError("");
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
      />
      <select
        ref={effortSelect}
        className={styles.modelLabelEffort}
        aria-label={`第 ${rowNumber} 行思考档位`}
        aria-describedby={error && customDraft === null ? errorId : undefined}
        data-testid={effortTestId}
        disabled={!displayedName.trim()}
        value={customDraft === null ? (currentIsCustom ? currentCustomEffort : effort) : editCustomEffort}
        onChange={(event) => {
          const selected = event.currentTarget.value;
          if (selected === editCustomEffort) {
            setCustomDraft(currentIsCustom ? effort : "");
            setError("");
            return;
          }
          const nextEffort = selected === currentCustomEffort ? effort : selected.startsWith("reuse:")
            ? selected.slice("reuse:".length)
            : selected;
          if (commit(displayedName, nextEffort)) setCustomDraft(null);
        }}
      >
        <option value="">{effort ? "清除档位" : "＋ 档位"}</option>
        {currentIsCustom && <option value={currentCustomEffort}>{effort}</option>}
        {choices.map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
        {reusableEfforts.length > 0 && (
          <optgroup label="本榜自定义">
            {reusableEfforts.map((option) => (
              <option key={option} value={`reuse:${option}`}>{option}</option>
            ))}
          </optgroup>
        )}
        <option value={editCustomEffort}>自定义…</option>
      </select>
      {customDraft !== null && (
        <div
          className={styles.modelLabelCustomEffort}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            event.stopPropagation();
            closeCustomEditor();
          }}
        >
          <input
            type="text"
            autoFocus
            aria-label={`第 ${rowNumber} 行自定义思考档位`}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            data-testid={`${effortTestId}-custom`}
            placeholder="自定义档位"
            value={customDraft}
            onChange={(event) => {
              setCustomDraft(event.currentTarget.value);
              setError("");
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              saveCustomEffort();
            }}
          />
          <button type="button" className={styles.chipBtn} data-testid={`${effortTestId}-save`} onClick={saveCustomEffort}>保存</button>
          <button type="button" className={styles.chipBtn} data-testid={`${effortTestId}-cancel`} onClick={closeCustomEditor}>取消</button>
        </div>
      )}
      {error && <span id={errorId} role="alert" className={styles.modelLabelError}>{error}</span>}
    </div>
  );
}
