"use client";

import { useSyncExternalStore } from "react";

export type UiTheme = "light" | "dark";

const storageKey = "wildbench-ui-theme";
const changeEvent = "wildbench:ui-theme-change";
let settleFrame: number | undefined;

function applyUiTheme(theme: UiTheme): void {
  const root = document.documentElement;
  if (theme !== getUiTheme()) {
    // Switch the foreground and background together. Interpolating each through
    // the opposite polarity can briefly hide text against the new surface.
    root.dataset.uiThemeSwitching = "true";
    if (settleFrame !== undefined) window.cancelAnimationFrame(settleFrame);
    settleFrame = window.requestAnimationFrame(() => {
      settleFrame = window.requestAnimationFrame(() => {
        delete root.dataset.uiThemeSwitching;
        settleFrame = undefined;
      });
    });
  }
  root.dataset.uiTheme = theme;
  root.style.colorScheme = theme;
}

function getUiTheme(): UiTheme {
  return document.documentElement.dataset.uiTheme === "dark" ? "dark" : "light";
}

function getServerTheme(): UiTheme {
  return "light";
}

function subscribe(listener: () => void): () => void {
  function onStorage(event: StorageEvent): void {
    if (event.key !== storageKey && event.key !== null) return;
    try {
      const storage = window.localStorage;
      if (!storage || event.storageArea !== storage) return;
      applyUiTheme(storage.getItem(storageKey) === "dark" ? "dark" : "light");
    } catch {
      // A blocked preference store should not cancel the currently painted theme.
      return;
    }
    listener();
  }

  window.addEventListener("storage", onStorage);
  window.addEventListener(changeEvent, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(changeEvent, listener);
  };
}

export function useUiTheme(): UiTheme {
  return useSyncExternalStore(subscribe, getUiTheme, getServerTheme);
}

export function setUiTheme(theme: UiTheme): boolean {
  applyUiTheme(theme);
  let saved = false;
  try {
    const storage = window.localStorage;
    if (storage) {
      storage.setItem(storageKey, theme);
      saved = true;
    }
  } catch {
    // Keep the painted selection when the browser cannot persist it.
  }
  window.dispatchEvent(new Event(changeEvent));
  return saved;
}

export function toggleUiTheme(): boolean {
  return setUiTheme(getUiTheme() === "light" ? "dark" : "light");
}
