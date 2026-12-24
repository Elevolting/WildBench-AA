/** Call once per opening; detach when the visible surface closes. */
export function retainEntrance(element: HTMLElement): () => void {
  element.removeAttribute("data-entry-settled");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const settleEntry = (preference: MediaQueryList | MediaQueryListEvent) => {
    // Canceling with CSS alone lets the same entrance replay when system
    // motion is enabled again while the same surface remains open.
    if (preference.matches) element.dataset.entrySettled = "";
  };
  settleEntry(reducedMotion);
  reducedMotion.addEventListener("change", settleEntry);
  return () => reducedMotion.removeEventListener("change", settleEntry);
}

export const retainDialogEntrance = retainEntrance;
