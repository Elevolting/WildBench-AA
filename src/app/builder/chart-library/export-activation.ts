/** Chromium touch click counts can continue across different controls after
 * scrolling. Only suppress a repeated activation of the same control. */
export function isRepeatedExportActivation<T extends object>(last: T | null, target: T, detail: number) {
  return detail > 1 && last === target;
}
