import { useEffect, useRef, useState } from "react";

const sessionKey = "wildbench.matrix-recovery.v1";
interface RecoveryFile { title: string; text: string }
interface RecoveryState { files: RecoveryFile[]; issue: string }

function readRecovery(): RecoveryState {
  try {
    const raw = window.sessionStorage.getItem(sessionKey);
    if (raw === null) return { files: [], issue: "" };
    const stored: unknown = JSON.parse(raw);
    if (!Array.isArray(stored) || !stored.every((file: unknown): file is RecoveryFile =>
      file !== null && typeof file === "object" && "text" in file && typeof file.text === "string" &&
      "title" in file && typeof file.title === "string")) throw new TypeError("待保存稿清单格式无效。");
    return { files: stored, issue: "" };
  } catch (error) {
    return { files: [], issue: `无法读取此标签页的待保存稿。${error instanceof Error ? error.message : String(error)}` };
  }
}

export function useMatrixRecovery() {
  const [state, setState] = useState(readRecovery);
  const current = useRef(state);
  function storedFiles() {
    const stored = readRecovery();
    return stored.issue ? current.current.files : stored.files;
  }
  function save(files: RecoveryFile[]) {
    let issue = "";
    try {
      if (files.length) window.sessionStorage.setItem(sessionKey, JSON.stringify(files));
      else window.sessionStorage.removeItem(sessionKey);
    } catch (error) {
      issue = `待保存稿未能保存在此标签页，离开前请先下载。${error instanceof Error ? error.message : String(error)}`;
    }
    current.current = { files, issue };
    setState(current.current);
  }
  useEffect(() => {
    if (!state.files.length) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state.files.length]);
  return {
    ...state,
    keep: (title: string, text: string) => {
      const files = [...storedFiles()];
      for (const file of current.current.files) {
        if (!files.some(saved => saved.text === file.text) && current.current.issue) files.push(file);
      }
      if (!files.some(file => file.text === text)) save([...files, { title, text }]);
    },
    discard: (text: string) => save((current.current.issue ? current.current.files : storedFiles()).filter(file => file.text !== text)),
  };
}
