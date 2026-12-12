import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { matrixDocumentTitle, matrixWorkId } from "./studio/_matrix/matrix-directory";

const sessionKey = "wildbench.matrix-recovery.v1";
export interface RecoveryFile { title: string; text: string; deletedId?: string }
interface RecoveryState {
  files: RecoveryFile[];
  issue: string;
  unreadable?: { raw: string | null };
}

const empty: RecoveryState = { files: [], issue: "" };
const listeners = new Set<() => void>();
let snapshot: RecoveryState | null = null;

function readRecovery(): RecoveryState {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(sessionKey);
    if (raw === null) return empty;
    const stored: unknown = JSON.parse(raw);
    if (!Array.isArray(stored) || !stored.every((file: unknown): file is RecoveryFile =>
      file !== null && typeof file === "object" && "text" in file && typeof file.text === "string" &&
      "title" in file && typeof file.title === "string" &&
      (!("deletedId" in file) || (typeof file.deletedId === "string" && file.deletedId.startsWith("work-"))))) throw new TypeError("待保存稿清单格式无效。");
    return { files: stored, issue: "" };
  } catch (error) {
    const reason = raw === null ? "无法访问此标签页的待保存稿清单。" : "待保存稿清单无法读取，已保留原文。";
    return { files: [], unreadable: { raw }, issue: `${reason}${error instanceof Error ? error.message : String(error)}` };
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

function persist(files: RecoveryFile[]): RecoveryState {
  let issue = "";
  try {
    if (files.length) window.sessionStorage.setItem(sessionKey, JSON.stringify(files));
    else window.sessionStorage.removeItem(sessionKey);
  } catch (error) {
    issue = `待保存稿未能保存在此标签页的存储中。刷新或关闭标签页前请先下载或保存副本。${error instanceof Error ? error.message : String(error)}`;
  }
  return { files, issue };
}

function save(files: RecoveryFile[]) {
  const current = getSnapshot();
  // Neither adding a new draft nor discarding it may replace an unreadable list.
  snapshot = current.unreadable ? { ...current, files } : persist(files);
  if (files.length) window.addEventListener("beforeunload", warn);
  else window.removeEventListener("beforeunload", warn);
  for (const listener of listeners) listener();
}

function keep(next: RecoveryFile) {
  const { files } = getSnapshot();
  if (!files.some(file => file.text === next.text && file.deletedId === next.deletedId)) save([...files, next]);
}

function discard(target: RecoveryFile) {
  save(getSnapshot().files.filter(file => file !== target));
}

export function useMatrixRemovalRecovery(hasPaste: (id: string) => boolean) {
  const recover = useEffectEvent((event: StorageEvent) => {
    if (event.storageArea !== window.localStorage || !event.key || event.newValue !== null || event.oldValue === null) return;
    const id = matrixWorkId(event.key);
    if (!id || (new URLSearchParams(window.location.search).get("matrix") !== id && !hasPaste(id))) return;
    keep({ deletedId: id, title: matrixDocumentTitle(event.oldValue), text: event.oldValue });
  });

  useEffect(() => {
    const onStorage = (event: StorageEvent) => recover(event);
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
}

export function useMatrixRecovery() {
  const state = useSyncExternalStore(subscribe, getSnapshot, () => empty);
  return { ...state, keep, discard };
}
