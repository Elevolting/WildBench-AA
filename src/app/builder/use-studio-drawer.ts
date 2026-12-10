import { useRef, useState, useSyncExternalStore, type FocusEvent, type RefObject } from "react";

const narrowQuery = "(max-width: 760px)";
const isNarrow = () => window.matchMedia(narrowQuery).matches;
const isServerNarrow = () => false;

function subscribeNarrow(listener: () => void) {
  const query = window.matchMedia(narrowQuery);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

export function useStudioDrawer() {
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow, isServerNarrow);
  const [choice, setChoice] = useState<boolean | null>(null);
  const lastField = useRef("");
  const collapsed = choice ?? narrow;
  function remember(event: FocusEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLElement && event.target.id) lastField.current = event.target.id;
  }
  function toggle(preview: RefObject<HTMLElement | null>) {
    setChoice(!collapsed);
    if (!narrow) return;
    requestAnimationFrame(() => {
      const field = collapsed ? document.getElementById(lastField.current) : preview.current;
      if (!field) return;
      field.scrollIntoView({ behavior: "instant", block: "start" });
      field.focus({ preventScroll: true });
    });
  }
  return { collapsed, remember, toggle, expand: () => setChoice(false) };
}
