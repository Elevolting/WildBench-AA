"use client";

import { useSyncExternalStore } from "react";

export type UiTheme = "light" | "dark";

const storageKey = "wildbench-ui-theme";
const changeEvent = "wildbench:ui-theme-change";

function applyUiTheme(theme: UiTheme): void {
  document.documentElement.dataset.uiTheme = theme;
  document.documentElement.style.colorScheme = theme;
}

function getUiTheme(): UiTheme {
  return document.documentElement.dataset.uiTheme === "dark" ? "dark" : "light";
}

function getServerTheme(): UiTheme {
  return "light";
}

function subscribe(listener: () => void): () => void {
  function onStorage(event: StorageEvent): void {
    if ((event.key === storageKey || event.key === null) && event.storageArea === window.localStorage) {
      applyUiTheme(window.localStorage.getItem(storageKey) === "dark" ? "dark" : "light");
      listener();
    }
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

export function setUiTheme(theme: UiTheme): void {
  window.localStorage.setItem(storageKey, theme);
  applyUiTheme(theme);
  window.dispatchEvent(new Event(changeEvent));
}

export function toggleUiTheme(): void {
  setUiTheme(getUiTheme() === "light" ? "dark" : "light");
}
