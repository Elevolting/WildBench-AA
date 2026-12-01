import { useState } from "react";

export function useRowSelection(count: number, initial: number, minimum: number) {
  const firstRows = () => Array.from({ length: Math.min(count, initial) }, (_, i) => i);
  const [stored, setSelected] = useState<number[]>(firstRows);
  const valid = stored.filter(i => i >= 0 && i < count);
  const selected = valid.length < Math.min(count, minimum)
    ? [...new Set([...valid, ...firstRows()])].slice(0, initial)
    : valid;
  if (selected.length !== stored.length || selected.some((i, n) => i !== stored[n])) {
    setSelected(selected);
  }
  return [selected, setSelected] as const;
}
