import type { MouseEventHandler } from "react";
import { Check, ClipboardCopy } from "lucide-react";
import styles from "./builder.module.css";
import toolbar from "./studio-toolbar.module.css";

interface CopyButtonProps {
  id: string;
  label: "Markdown" | "复制图片";
  title: string;
  copied: boolean;
  busy?: boolean;
  disabled: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
}

export function StudioCopyButton({ id, label, title, copied, busy, disabled, onClick }: CopyButtonProps) {
  const action = label === "Markdown" ? "复制 Markdown" : label;
  return <button type="button" id={id} className={styles.iconBtn}
    aria-label={action} aria-busy={busy || undefined} aria-disabled={busy || undefined}
    disabled={disabled} title={title} onClick={event => { if (!busy) onClick(event); }}
    onKeyDown={event => {
      if (busy && (event.key === "Enter" || event.key === " ")) event.preventDefault();
    }}>
    {copied ? <Check size={14} /> : <ClipboardCopy size={14} />}
    <span className={toolbar.copyLabel} data-label={label} aria-live="polite">
      <span>{busy ? "复制中…" : copied ? "已复制" : label}</span>
    </span>
  </button>;
}
