import { useRef, type MouseEvent, type PointerEvent } from "react";
import { guardPointerContinuation } from "./board-action";
import styles from "./figure-frame-editor.module.css";

type FooterAction = "cancel" | "reset" | "apply";
type Props = {
  canReset: boolean;
  canApply: boolean;
  showReset: boolean;
  applyLabel: string;
  onAction: (action: FooterAction) => void;
};

export function FrameFooter({ canReset, canApply, showReset, applyLabel, onAction }: Props) {
  const footerTouch = useRef<{ id: number; x: number; y: number; button: HTMLButtonElement } | null>(null);

  function activate(event: MouseEvent<HTMLButtonElement>) {
    const action = event.currentTarget.dataset.frameFooter;
    if (action !== "cancel" && action !== "reset" && action !== "apply") return;
    guardPointerContinuation(event.nativeEvent, event.currentTarget.ownerDocument.defaultView);
    onAction(action);
  }

  function beginFooterTouch(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === "touch" && event.isPrimary && event.button === 0 && event.nativeEvent.isTrusted) {
      footerTouch.current = { id: event.pointerId, x: event.clientX, y: event.clientY, button: event.currentTarget };
    }
  }

  function moveFooterTouch(event: PointerEvent<HTMLButtonElement>) {
    const touch = footerTouch.current;
    if (touch?.id === event.pointerId && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 8) {
      footerTouch.current = null;
    }
  }

  function abortFooterTouch(event: PointerEvent<HTMLButtonElement>) {
    if (footerTouch.current?.id === event.pointerId) footerTouch.current = null;
  }

  function finishFooterTouch(event: PointerEvent<HTMLButtonElement>) {
    const touch = footerTouch.current;
    if (touch?.id !== event.pointerId) return;
    moveFooterTouch(event);
    if (!footerTouch.current) return;
    footerTouch.current = null;
    const hit = event.currentTarget.ownerDocument.elementFromPoint(event.clientX, event.clientY);
    if (touch.button !== event.currentTarget || !hit || !touch.button.contains(hit) || touch.button.disabled) return;
    // A clean tap on a footer action can be missing its compatibility click
    // just after a captured drag. Run it once and suppress a matching follow-up.
    activate(event);
  }

  const footerPointerHandlers = {
    onPointerDown: beginFooterTouch, onPointerMove: moveFooterTouch,
    onPointerCancel: abortFooterTouch, onPointerUp: finishFooterTouch,
  };

  const events = { ...footerPointerHandlers, onClick: activate };
  return <footer>
    {showReset && <button type="button" data-frame-footer="reset" {...events} disabled={!canReset}>恢复原外框</button>}
    <button type="button" data-frame-footer="cancel" {...events}>取消</button>
    <button type="button" className={styles.primary} data-frame-footer="apply" {...events} disabled={!canApply}>{applyLabel}</button>
  </footer>;
}
