import styles from "../builder.module.css";
import { guardPointerContinuation, preventRepeatedBoardAction } from "../board-action";

interface DiscardProps {
  id?: string;
  disabled?: boolean;
  message: string;
  onDiscard: () => void;
  onError: (reason: string) => void;
  children: string;
}

export function DiscardDraft({ message, onDiscard, onError, children, ...button }: DiscardProps) {
  return <button type="button" {...button} className={`${styles.iconBtn} ${styles.dangerBtn}`} onKeyDown={preventRepeatedBoardAction}
    onClick={event => {
      if (event.detail > 1 || !window.confirm(message)) return;
      // Removing a row can move the next draft under the same pointer.
      guardPointerContinuation(event.nativeEvent, event.currentTarget.ownerDocument.defaultView);
      try { onDiscard(); }
      catch (error) { onError(error instanceof Error ? error.message : String(error)); }
    }}>{children}</button>;
}
