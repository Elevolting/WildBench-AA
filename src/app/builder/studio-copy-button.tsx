import type { KeyboardEvent, MouseEventHandler } from "react";
import { Check, ClipboardCopy } from "lucide-react";
import styles from "./builder.module.css";
import toolbar from "./studio-toolbar.module.css";

/** Keep the active export in the tab order. The publisher owns the synchronous request lock. */
export function downloadButton(id: string, pending: string | null, blocked: boolean) {
  const busy = pending === id;
  return {
    id,
    disabled: !busy && (blocked || pending !== null),
    "aria-disabled": busy || undefined,
    "aria-busy": busy || undefined,
    style: busy ? { cursor: "progress" } : undefined,
    onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
      if ((event.key === "Enter" || event.key === " ") &&
        (busy || event.repeat || event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
    },
  };
}

export function DownloadStatus({ id, pending, done }: { id: string; pending: string | null; done: boolean }) {
  return <span className="sr-only" role="status" id={id} data-export-exclude="true">
    {pending && !pending.includes("-copy-") ? "正在准备导出…" : done ? "已发起文件下载。" : ""}
  </span>;
}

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
    disabled={!busy && disabled} title={title} onClick={event => { if (!busy) onClick(event); }}
    onKeyDown={event => {
      if ((busy || event.repeat || event.nativeEvent.isComposing || event.keyCode === 229) && (event.key === "Enter" || event.key === " ")) event.preventDefault();
    }}>
    {copied ? <Check size={14} /> : <ClipboardCopy size={14} />}
    <span className={toolbar.copyLabel} data-label={label} aria-live="polite">
      <span>{busy ? "复制中…" : copied ? "已复制" : label}</span>
    </span>
  </button>;
}
