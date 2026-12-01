import type { KeyboardEvent } from "react";

export function closeDialogFromSearch(event: KeyboardEvent<HTMLDialogElement>, close: () => void): void {
  if (event.key !== "Escape" || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement) || event.target.type !== "search") return;
  event.preventDefault();
  event.stopPropagation();
  close();
}
