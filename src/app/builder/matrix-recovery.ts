import { useSyncExternalStore } from "react";

const sessionKey = "wildbench.matrix-recovery.v1";
interface RecoveryFile { title: string; text: string }
interface RecoveryState { files: RecoveryFile[]; issue: string }

const empty: RecoveryState = { files: [], issue: "" };
const listeners = new Set<() => void>();
let snapshot: RecoveryState | null = null;

function readRecovery(): RecoveryState {
  try {
    const raw = window.sessionStorage.getItem(sessionKey);
    if (raw === null) return empty;
    const stored: unknown = JSON.parse(raw);
    if (!Array.isArray(stored) || !stored.every((file: unknown): file is RecoveryFile =>
      file !== null && typeof file === "object" && "text" in file && typeof file.text === "string" &&
      "title" in file && typeof file.title === "string")) throw new TypeError("待保存稿清单格式无效。");
    return { files: stored, issue: "" };
  } catch (error) {
    return { files: [], issue: `无法读取此标签页的待保存稿。${error instanceof Error ? error.message : String(error)}` };
  }
}

function warn(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

function getSnapshot(): RecoveryState {
  if (snapshot === null) {
    snapshot = readRecovery();
    if (snapshot.files.length) window.addEventListener("beforeunload", warn);
  }
  return snapshot;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function save(files: RecoveryFile[]) {
  let issue = "";
  try {
    if (files.length) window.sessionStorage.setItem(sessionKey, JSON.stringify(files));
    else window.sessionStorage.removeItem(sessionKey);
  } catch (error) {
    issue = `待保存稿未能保存在此标签页的存储中。刷新或关闭标签页前请先下载或保存副本。${error instanceof Error ? error.message : String(error)}`;
  }
  snapshot = { files, issue };
  if (files.length) window.addEventListener("beforeunload", warn);
  else window.removeEventListener("beforeunload", warn);
  for (const listener of listeners) listener();
}

function keep(title: string, text: string) {
  const { files } = getSnapshot();
  if (!files.some(file => file.text === text)) save([...files, { title, text }]);
}

function discard(text: string) {
  save(getSnapshot().files.filter(file => file.text !== text));
}

export function useMatrixRecovery() {
  const state = useSyncExternalStore(subscribe, getSnapshot, () => empty);
  return { ...state, keep, discard };
}
