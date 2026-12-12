import { useState, useSyncExternalStore } from "react";
import { useUnsavedWarning } from "../use-unsaved-warning";

// Each editor owns its store. A keystroke notifies the cell and validation UI without repainting the table.
function createRowDraftStore<T>() {
  let entries: ReadonlyMap<string, T> = new Map();
  const listeners = new Set<() => void>();

  function publish(next: ReadonlyMap<string, T>) {
    entries = next;
    for (const notify of listeners) notify();
  }

  return {
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    snapshot: () => entries,
    dirty: () => entries.size > 0,
    update: (key: string, draft: T) => publish(new Map(entries).set(key, draft)),
    discard(key: string) {
      if (!entries.has(key)) return;
      const next = new Map(entries);
      next.delete(key);
      publish(next);
    },
    clear: () => publish(new Map()),
  };
}

type RowDraftStore<T> = ReturnType<typeof createRowDraftStore<T>>;

export function useRowDraftStore<T>() {
  const [store] = useState(createRowDraftStore<T>);
  return store;
}

export function useRowDraft<T>(store: RowDraftStore<T>, key: string) {
  const read = () => store.snapshot().get(key);
  return useSyncExternalStore(store.subscribe, read, read);
}

export function useRowDrafts<T>(store: RowDraftStore<T>) {
  return useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
}

export function RowDraftWarning<T>({ store }: { store: RowDraftStore<T> }) {
  useUnsavedWarning(useSyncExternalStore(store.subscribe, store.dirty, store.dirty));
  return null;
}
