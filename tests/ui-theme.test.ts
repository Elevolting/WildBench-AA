import assert from "node:assert/strict";
import { test } from "node:test";
import { setUiTheme, toggleUiTheme } from "../src/app/builder/ui-theme";
import { retainDialogEntrance } from "../src/app/builder/dialog-entry-motion";

test("the UI theme remains switchable when preference storage is missing or denied", () => {
  const html = { dataset: { uiTheme: "light" } as { uiTheme: string; uiThemeSwitching?: string }, style: { colorScheme: "light" } };
  const env = new EventTarget();
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  function nextFrame() {
    const snapshot = [...frames.values()];
    frames.clear();
    snapshot.forEach(run => run(frameId));
  }
  Object.defineProperties(env, {
    requestAnimationFrame: { value: (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId; } },
    cancelAnimationFrame: { value: (id: number) => { frames.delete(id); } },
  });
  const signals: string[] = [];
  env.addEventListener("wildbench:ui-theme-change", () => signals.push(html.dataset.uiTheme));
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: env });
    Object.defineProperty(globalThis, "document", { configurable: true, value: { documentElement: html } });
    Object.defineProperty(env, "localStorage", { configurable: true, value: null });
    assert.equal(setUiTheme("dark"), false);
    assert.equal(html.dataset.uiTheme, "dark");
    assert.equal(html.style.colorScheme, "dark");
    assert.equal(html.dataset.uiThemeSwitching, "true");
    nextFrame();
    Object.defineProperty(env, "localStorage", { configurable: true, get() { throw new DOMException("denied", "SecurityError"); } });
    assert.equal(toggleUiTheme(), false);
    assert.equal(html.dataset.uiTheme, "light");
    assert.equal(html.style.colorScheme, "light");
    assert.equal(frames.size, 1); // A rapid second toggle cancels the old cleanup.
    nextFrame();
    assert.equal(html.dataset.uiThemeSwitching, "true");
    nextFrame();
    assert.equal(html.dataset.uiThemeSwitching, undefined);
    const written: [string, string][] = [];
    Object.defineProperty(env, "localStorage", { configurable: true, value: { setItem(k: string, v: string) { written.push([k, v]); } } });
    assert.equal(toggleUiTheme(), true);
    assert.deepEqual(written, [["wildbench-ui-theme", "dark"]]);
    assert.deepEqual(signals, ["dark", "light", "dark"]);
    nextFrame();
    nextFrame();
    assert.equal(html.dataset.uiThemeSwitching, undefined);
  } finally {
    if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (oldDocument) Object.defineProperty(globalThis, "document", oldDocument);
    else Reflect.deleteProperty(globalThis, "document");
  }
});

test("restoring normal motion does not replay an already-open dialog", () => {
  const listeners = new Set<(event: Pick<MediaQueryListEvent, "matches">) => void>();
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const preference = {
    matches: false,
    addEventListener: (_type: string, listener: (event: Pick<MediaQueryListEvent, "matches">) => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: Pick<MediaQueryListEvent, "matches">) => void) => listeners.delete(listener),
  };
  const dataset: Record<string, string> = { entrySettled: "" };
  const dialog = {
    dataset,
    removeAttribute: (attribute: string) => {
      assert.equal(attribute, "data-entry-settled");
      delete dataset.entrySettled;
    },
  } as unknown as HTMLElement;
  function change(matches: boolean) {
    preference.matches = matches;
    for (const listener of listeners) listener({ matches });
  }
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: {
      matchMedia(query: string) {
        assert.equal(query, "(prefers-reduced-motion: reduce)");
        return preference;
      },
    } });
    const firstClose = retainDialogEntrance(dialog);
    assert.equal(dataset.entrySettled, undefined, "a genuinely new normal open may animate");
    assert.equal(listeners.size, 1);
    change(true);
    assert.equal(dataset.entrySettled, "");
    change(false);
    assert.equal(dataset.entrySettled, "", "restoring normal motion leaves this same opening settled");
    firstClose();
    assert.equal(listeners.size, 0);
    const secondClose = retainDialogEntrance(dialog);
    assert.equal(dataset.entrySettled, undefined, "the next opening is separate");
    secondClose();
    change(true);
    assert.equal(dataset.entrySettled, undefined, "a closed dialog has no live listener");
    const thirdClose = retainDialogEntrance(dialog);
    assert.equal(dataset.entrySettled, "", "initially reduced opens at the end state");
    change(false);
    assert.equal(dataset.entrySettled, "");
    thirdClose();
    assert.equal(listeners.size, 0);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
