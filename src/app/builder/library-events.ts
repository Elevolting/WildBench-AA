// Each library needs one native listener, regardless of the number of cards on screen.
export function createLibraryEvents(keys: readonly string[]) {
  const listeners = new Set<() => void>();

  function publish() {
    for (const notify of listeners) notify();
  }

  function onStorage(event: StorageEvent) {
    if (event.key === null || keys.includes(event.key)) publish();
  }

  function subscribe(notify: () => void) {
    if (!listeners.size) window.addEventListener("storage", onStorage);
    listeners.add(notify);
    return () => {
      listeners.delete(notify);
      if (!listeners.size) window.removeEventListener("storage", onStorage);
    };
  }

  return { publish, subscribe };
}
