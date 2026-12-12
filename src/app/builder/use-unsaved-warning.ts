import { useLayoutEffect } from "react";

const pending = new Set<symbol>();

export function hasUnsavedChanges(): boolean {
  return pending.size > 0;
}

export function confirmWorkspaceExit(dirty: boolean | undefined): boolean {
  return !(dirty ?? hasUnsavedChanges()) || window.confirm("还有未保存的修改。离开工作台可能丢失这些输入，确定离开吗？");
}

function warn(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

// A client-side history traversal can unmount the editor without firing beforeunload or Link.onNavigate.
function guardTraversal(event: Event) {
  if (!event.cancelable || event.defaultPrevented || !("navigationType" in event) || event.navigationType !== "traverse" ||
      !("destination" in event)) return;
  const target = event.destination;
  if (!target || typeof target !== "object" || !("sameDocument" in target) || !target.sameDocument ||
      !("url" in target) || typeof target.url !== "string") return;
  const url = new URL(target.url);
  if (url.pathname === window.location.pathname) return;
  if (!confirmWorkspaceExit(undefined)) event.preventDefault();
}

export function warnUntilSaved() {
  const owner = Symbol();
  const navigation = "navigation" in window && window.navigation instanceof EventTarget ? window.navigation : null;
  if (!pending.size) {
    window.addEventListener("beforeunload", warn);
    navigation?.addEventListener("navigate", guardTraversal);
  }
  pending.add(owner);
  return () => {
    pending.delete(owner);
    if (pending.size) return;
    window.removeEventListener("beforeunload", warn);
    navigation?.removeEventListener("navigate", guardTraversal);
  };
}

export function useUnsavedWarning(dirty: boolean) {
  useLayoutEffect(() => {
    if (dirty) return warnUntilSaved();
  }, [dirty]);
}
