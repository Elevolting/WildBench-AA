import { ChevronDown } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import styles from "./builder.module.css";

export function useToolDisclosure(id: string) {
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // A visible toggle signals the compact layout, including landscape and zoom.
  useLayoutEffect(() => {
    const button = trigger.current;
    if (!button) return;
    const observer = new ResizeObserver(() => {
      if (button.getClientRects().length && panel.current?.matches(":focus-within, :has(dialog[open])")) {
        setExpanded(true);
      }
    });
    observer.observe(button);
    return () => observer.disconnect();
  }, []);

  function close(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing ||
        !expanded || !trigger.current?.getClientRects().length || !(event.target instanceof Element)) return;
    const nested = event.target.closest("dialog, select, [popover], details[open]");
    if (nested && event.currentTarget.contains(nested)) return;
    event.preventDefault();
    event.stopPropagation();
    trigger.current.focus();
    setExpanded(false);
  }

  return {
    button: { id: id + "-toggle", ref: trigger, "aria-expanded": expanded, "aria-controls": id,
      onClick: () => setExpanded(open => !open) },
    group: { id, ref: panel, "data-expanded": expanded, onKeyDown: close },
  };
}

// Leave export hosts, file inputs and dialogs mounted across viewport changes.
export function CompactTools({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const tools = useToolDisclosure(id);
  return <>
    <button type="button" {...tools.button} className={`${styles.iconBtn} ${styles.compactToggle}`}>
      {label} <ChevronDown size={14} />
    </button>
    <div {...tools.group} role="group" aria-label={label} className={styles.compactPanel}>
      {children}
    </div>
  </>;
}
