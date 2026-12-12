import { useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import { FileUp } from "lucide-react";
import type { RankingFile } from "../../../shared/ranking";
import { prepareRankingImport, readRankingFile } from "./ranking-project-file";
import type { LeaderboardArchive } from "../leaderboard-store";
import { RankingBoardOptions } from "./ranking-board-controls";
import styles from "../builder.module.css";
import dialog from "../editor-dialog.module.css";

interface RankingFileInputProps {
  buttonId: string;
  inputId: string;
  boardId: string;
  className?: string;
  disabled?: boolean;
  saveError: string;
  onImport: (project: RankingFile) => Promise<boolean>;
  onError: (message: string) => void;
}

function ArchivePicker({ archive, workspace, onOpen, onCancel, saveError }: {
  saveError: string;
  workspace: HTMLElement;
  archive: LeaderboardArchive;
  onOpen: (project: RankingFile) => Promise<void>;
  onCancel: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(archive.selectedIndex);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const item = archive.boards[selected];

  useLayoutEffect(() => {
    const element = modal.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function openSelection() {
    if (busy) return;
    setBusy(true);
    try {
      const project = await prepareRankingImport(item);
      if (modal.current?.open) await onOpen(project);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <dialog ref={modal} id="ranking-archive-picker" aria-labelledby="ranking-archive-title"
      className={dialog.confirm} onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
      <h2 id="ranking-archive-title">从榜单原件恢复</h2>
      <p>可读取 {archive.boards.length} 张榜单。选择一张作为独立副本打开，现有作品都会保留。</p>
      <select id="ranking-archive-select" aria-label="选择要恢复的榜单" className={styles.boardSelect}
        value={item.id} disabled={busy} onChange={event => { setSelected(event.currentTarget.selectedIndex); setError(""); }}>
        <RankingBoardOptions boards={archive.boards} />
      </select>
      <p id="ranking-archive-summary">{item.dataset.metric} · {item.dataset.source}</p>
      {archive.issues.length > 0 && <details id="ranking-archive-damaged">
        <summary>另有 {archive.issues.length} 张无法读取</summary>
        <ul>{archive.issues.map((message, index) => <li key={index}>{message}</li>)}</ul>
      </details>}
      {(error || saveError) && <p role="alert" id="ranking-archive-error" className={styles.error}>{error || saveError}</p>}
      <div className={dialog.actions}>
        <button id="ranking-archive-cancel" type="button" className={styles.chipBtn} disabled={busy} onClick={onCancel}>取消</button>
        <button id="ranking-archive-copy" type="button" className={styles.presetApplyBtn} disabled={busy}
          onClick={openSelection}>{busy ? "正在核对…" : "作为副本打开"}</button>
      </div>
    </dialog>, workspace,
  );
}

export function RankingFileInput({ buttonId, inputId, boardId, className, disabled, saveError, onImport, onError }: RankingFileInputProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const [reading, setReading] = useState(false);
  const [selection, setSelection] = useState<{ archive: LeaderboardArchive; workspace: HTMLElement } | null>(null);
  useLayoutEffect(() => () => { sequence.current++; }, [boardId]);

  async function read(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const workspace = event.currentTarget.closest("main");
    const request = ++sequence.current;
    onError("");
    setReading(true);
    try {
      const text = await file.text();
      if (sequence.current !== request) return;
      const document = readRankingFile(text);
      if ("boards" in document) {
        if (!workspace) throw new Error("未找到当前工作区，无法选择要恢复的榜单。");
        setSelection({ archive: document, workspace });
        return;
      }
      const project = await prepareRankingImport(document);
      if (sequence.current === request) await onImport(project);
    } catch (issue) {
      if (sequence.current === request) onError(`${file.name} 导入失败。${issue instanceof Error ? issue.message : String(issue)}`);
    } finally {
      setReading(false);
    }
  }

  return <>
    <button id={buttonId} type="button" className={className} disabled={disabled || reading}
      title="导入单榜 JSON，或从榜单库原件中选择作品，作为独立副本打开" onClick={() => fileRef.current?.click()}>
      <FileUp size={15} /> {reading ? "正在导入…" : "导入 JSON"}
    </button>
    {selection && <ArchivePicker {...selection} saveError={saveError} onCancel={() => setSelection(null)}
      onOpen={async project => { if (await onImport(project)) setSelection(null); }} />}
    <input id={inputId} ref={fileRef} type="file" accept=".json,application/json" onChange={read} hidden />
  </>;
}
