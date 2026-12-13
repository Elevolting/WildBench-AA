import { useLayoutEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type RefObject } from "react";

const narrowQuery = "(max-width: 760px)";
const isNarrow = () => window.matchMedia(narrowQuery).matches;
const isServerNarrow = () => false;

function subscribeNarrow(listener: () => void) {
  const query = window.matchMedia(narrowQuery);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

export function useStudioDrawer(pasteBoardId?: string) {
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow, isServerNarrow);
  const [choice, setChoice] = useState<boolean | null>(null);
  const lastField = useRef("");
  const collapsed = choice ?? narrow;
  const paste = useRef<{
    text: string; start: number; end: number; direction: HTMLTextAreaElement["selectionDirection"];
    top: number; left: number;
  } | null>(null);
  const pasteFrame = useRef<number | null>(null);
  function cancelPasteFrame() {
    if (pasteFrame.current !== null) cancelAnimationFrame(pasteFrame.current);
    pasteFrame.current = null;
  }
  // A pending return belongs only to this mounted board and narrow layout.
  useLayoutEffect(() => () => {
    cancelPasteFrame();
    paste.current = null;
  }, [pasteBoardId, narrow]);
  function remember(event: FocusEvent<HTMLDivElement>) {
    paste.current = null;
    if (event.target instanceof HTMLElement && event.target.id) lastField.current = event.target.id;
  }
  function toggle(preview: RefObject<HTMLElement | null>) {
    const awaitingFrame = pasteFrame.current !== null;
    cancelPasteFrame();
    setChoice(!collapsed);
    if (!narrow) return;
    if (pasteBoardId && lastField.current === "studio-paste-input") {
      const id = lastField.current;
      if (collapsed) {
        const saved = paste.current;
        const trigger = document.activeElement;
        pasteFrame.current = requestAnimationFrame(() => {
          pasteFrame.current = null;
          if (!saved || paste.current !== saved) return;
          paste.current = null;
          const field = document.getElementById(id);
          if (!(field instanceof HTMLTextAreaElement) || field.value !== saved.text ||
              document.activeElement !== trigger || !document.hasFocus() || !isNarrow()) return;
          field.scrollIntoView({ behavior: "instant", block: "center" });
          field.focus({ preventScroll: true });
          field.setSelectionRange(saved.start, saved.end, saved.direction);
          field.scrollTop = saved.top;
          field.scrollLeft = saved.left;
        });
        return;
      }
      // Focus has already moved to the drawer button. Read the live selection
      // before React unmounts the textarea, not the range at last focus.
      const field = document.getElementById(id);
      // An immediate second collapse can precede the first focus frame.
      // Do not replace a pending range with an untouched new node's 0:0.
      if (!(field instanceof HTMLTextAreaElement)) paste.current = null;
      else if (!awaitingFrame || field.value !== paste.current?.text) {
        paste.current = {
          text: field.value, start: field.selectionStart, end: field.selectionEnd,
          direction: field.selectionDirection, top: field.scrollTop, left: field.scrollLeft,
        };
      }
    } else paste.current = null;
    const closingPaste = paste.current !== null;
    const trigger = document.activeElement;
    const frame = requestAnimationFrame(() => {
      if (closingPaste) {
        pasteFrame.current = null;
        if (document.activeElement !== trigger || !document.hasFocus()) return;
      }
      const field = collapsed ? document.getElementById(lastField.current) : preview.current;
      if (!field) return;
      field.scrollIntoView({ behavior: "instant", block: "start" });
      field.focus({ preventScroll: true });
    });
    if (closingPaste) pasteFrame.current = frame;
  }
  return { collapsed, remember, toggle, expand: () => setChoice(false) };
}
