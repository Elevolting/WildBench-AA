import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import styles from "./builder.module.css";
import fieldStyles from "./editor-fields.module.css";
import motion from "./motion.module.css";

export function StudioRowVisibility({ testId, name, hidden, onToggle }: {
  testId: string;
  name: string;
  hidden: boolean;
  onToggle: () => void;
}) {
  const label = `${hidden ? "显示" : "隐藏"} ${name}`;
  return <button type="button" className={`${fieldStyles.rowVisibility} ${motion.interactivePill}`} data-testid={testId}
    aria-pressed={hidden} aria-label={label} title={label} onClick={onToggle}>
    {hidden ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
  </button>;
}

export function StudioHiddenRows({ id, count, onShowAll }: { id: string; count: number; onShowAll: () => void }) {
  if (count === 0) return null;
  return <span className={fieldStyles.hiddenRowsControl}>
    <span role="status">已隐藏 {count} 项</span>
    <span aria-hidden="true">·</span>
    <button type="button" id={id} className={styles.chipBtn} onClick={onShowAll}>全部显示</button>
  </span>;
}

export function StudioColumnHeader({ id, label, value, placeholder, maxLength, onEdit }: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  maxLength: number;
  onEdit: (value: string) => string | null;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? value;
  return <span className={fieldStyles.columnHeader}>
    <input id={id} type="text" data-studio-column-header title="点击直接修改列名" aria-label={label}
      value={text} placeholder={placeholder} maxLength={maxLength}
      onChange={event => {
        const input = event.currentTarget;
        setDraft(input.value);
        input.setCustomValidity(onEdit(input.value.trim()) ?? "");
      }}
      onBlur={event => {
        if (!event.currentTarget.reportValidity()) return;
        setDraft(null);
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter" && event.currentTarget.reportValidity()) event.currentTarget.blur();
        if (event.key === "Escape") {
          event.currentTarget.setCustomValidity("");
          event.currentTarget.blur();
        }
      }} />
    <span aria-hidden="true">{text || placeholder}</span>
  </span>;
}

// Data colors are the older, underlying layer. While a work-local row
// override wins, changing that hidden value would save an invisible edit.
export function StudioRowColorHint() {
  return <small id="studio-row-color-layer">标有“样式”的行已由作品样式覆盖。请在「图表样式 → 单行覆盖」修改或复位后再调原色。</small>;
}

export function StudioCoveredColor({ id, testId, label, value }: {
  id?: string; testId?: string; label: string; value: string;
}) {
  return <span style={{ display: "inline-grid", justifyItems: "center", gap: 2 }}>
    <input type="color" id={id} data-testid={testId} aria-label={label + "（单行覆盖）"}
      disabled value={value} aria-describedby="studio-row-color-layer"
      style={{ width: 24, height: 24, opacity: 1, padding: 1 }} />
    <small style={{ whiteSpace: "nowrap", fontSize: 11 }}>样式</small>
  </span>;
}
