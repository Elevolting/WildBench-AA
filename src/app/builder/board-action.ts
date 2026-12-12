import type { MouseEventHandler } from "react";

/** Keyboard activation has detail 0. Later clicks can target a newly selected board. */
export function onBoardAction(action: () => void): MouseEventHandler<HTMLButtonElement> {
  return event => {
    if (event.detail <= 1) action();
  };
}
