import { useEffect, useRef, type ReactNode } from "react";
import styles from "./builder.module.css";
import dialog from "./editor-dialog.module.css";

function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return ref;
}

export function EditorDrawer({ children, onCancel }: { children: ReactNode; onCancel: () => void }) {
  const ref = useModal();
  return <dialog id="editor-batch-dialog" ref={ref} className={dialog.drawer} aria-labelledby="editor-drawer-title"
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onCancel(); }}>
    {children}
  </dialog>;
}

export function DiscardDialog({ onContinue, onDiscard, message, idPrefix }: {
  onContinue: () => void;
  onDiscard: () => void;
  message?: string;
  idPrefix?: string;
}) {
  const prefix = idPrefix ?? "editor-discard";
  const ref = useModal();
  function finish(decision: () => void) {
    // Restore native dialog focus before the parent removes the confirmation.
    ref.current?.close();
    decision();
  }

  return <dialog ref={ref} id={`${prefix}-dialog`} className={dialog.confirm}
    aria-labelledby={`${prefix}-title`} aria-describedby={`${prefix}-body`}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); finish(onContinue); }}>
    <h2 id={`${prefix}-title`}>放弃本次修改？</h2>
    <p id={`${prefix}-body`}>{message ?? "榜单尚未保存。放弃后，未保存的修改和粘贴原文都会丢失。"}</p>
    <div className={`${styles.actions} ${dialog.actions}`}>
      <button id={`${prefix}-continue`} className={styles.darkBtn} type="button" onClick={() => finish(onContinue)}>继续编辑</button>
      <button id={`${prefix}-confirm`} className={`${styles.chipBtn} ${styles.dangerBtn}`} type="button"
        onClick={() => finish(onDiscard)}>放弃修改</button>
    </div>
  </dialog>;
}
