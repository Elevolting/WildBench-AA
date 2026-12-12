import type { KeyboardEvent, MouseEventHandler } from "react";

/** Keyboard activation has detail 0. Later clicks can target a newly selected board. */
export function onBoardAction(action: () => void): MouseEventHandler<HTMLButtonElement> {
  return event => {
    if (event.detail <= 1) action();
  };
}

// A held key can follow focus from a closing dialog back to its opener.
export function preventRepeatedBoardAction(event: KeyboardEvent<HTMLElement>) {
  if (!event.repeat || event.nativeEvent.isComposing || !(event.target instanceof HTMLButtonElement)) return;
  if (event.key === "Enter" || event.key === " ") event.preventDefault();
}
