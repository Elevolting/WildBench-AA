import type { MouseEventHandler } from "react";
import { Check, ClipboardCopy } from "lucide-react";
import styles from "./builder.module.css";
import toolbar from "./studio-toolbar.module.css";

interface CopyButtonProps {
  id: string;
  label: "Markdown" | "复制图片";
  title: string;
  copied: boolean;
  disabled: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
}

export function StudioCopyButton({ id, label, title, copied, disabled, onClick }: CopyButtonProps) {
  const action = label === "Markdown" ? "复制 Markdown" : label;
  return <button type="button" id={id} className={styles.iconBtn}
    aria-label={action} disabled={disabled} title={title} onClick={onClick}>
    {copied ? <Check size={14} /> : <ClipboardCopy size={14} />}
    <span className={toolbar.copyLabel} data-label={label} aria-live="polite">
      <span>{copied ? "已复制" : label}</span>
    </span>
  </button>;
}
