import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import styles from "./builder.module.css";
import motion from "./motion.module.css";

export function StudioRowVisibility({ testId, name, hidden, onToggle }: {
  testId: string;
  name: string;
  hidden: boolean;
  onToggle: () => void;
}) {
  const label = `${hidden ? "显示" : "隐藏"} ${name}`;
  return <button type="button" className={`${styles.rowVisibility} ${motion.interactivePill}`} data-testid={testId}
    aria-pressed={hidden} aria-label={label} title={label} onClick={onToggle}>
    {hidden ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
  </button>;
}

export function StudioHiddenRows({ id, count, onShowAll }: { id: string; count: number; onShowAll: () => void }) {
  if (count === 0) return null;
  return <span className={styles.hiddenRowsControl}>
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
  return <span className={styles.columnHeader}>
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
