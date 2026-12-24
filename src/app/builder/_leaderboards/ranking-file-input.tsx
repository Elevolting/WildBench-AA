import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import { FileUp } from "lucide-react";
import type { RankingFile } from "../../../shared/ranking";
import { prepareRankingImport, readRankingFile } from "./ranking-project-file";
import type { LeaderboardArchive } from "../leaderboard-store";
import { RankingBoardOptions } from "./ranking-board-controls";
import styles from "../builder.module.css";
import dialog from "../editor-dialog.module.css";

import { useJoinedLibrary } from "../work-session";
import { pinWorkVisit } from "../work-session-headers";
import { pendingImports, prepareImport, watchImports, type PendingImport, type RankingImport } from "../studio/ranking-import";

interface RankingFileInputProps {
  buttonId: string;
  inputId: string;
  boardId: string;
  className?: string;
  disabled?: boolean;
  saveError: string;
  onImport: (project: RankingFile | undefined, candidate?: RankingImport) => Promise<boolean>;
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
  const library = useJoinedLibrary()?.identity.id;
  const [pending, setPending] = useState<PendingImport[]>([]);
  const [checkError, setCheckError] = useState("");
  useEffect(() => {
    if (!library) return;
    let generation = 0;
    function refresh() {
      const current = ++generation;
      let failed = 0;
      pendingImports(library!, () => { ++failed; }).then(rows => {
        if (current === generation) {
          setPending(rows);
          setCheckError(failed ? `本库有 ${failed} 条导入记录无法读取，已保留。请核对作品中心和原件。` : "");
        }
      }, issue => {
        if (current === generation) { setPending([]); setCheckError(issue instanceof Error ? issue.message : String(issue)); }
      });
    }
    const stop = watchImports(refresh);
    refresh();
    return () => { ++generation; stop(); };
  }, [library]);
  const sequence = useRef(0);
  const [reading, setReading] = useState(false);
  const [selection, setSelection] = useState<{ archive: LeaderboardArchive; workspace: HTMLElement; check: () => void } | null>(null);
  useLayoutEffect(() => () => { sequence.current++; }, [boardId, library]);

  async function read(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const workspace = event.currentTarget.closest("main");
    const check = pinWorkVisit(library);
    const request = ++sequence.current;
    onError("");
    setReading(true);
    try {
      const bytes = await file.arrayBuffer();
      check();
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
      catch { throw new Error("文件不是有效的 UTF-8，未写入任何作品。请保留原文件，另存为 UTF-8 副本后再导入。"); }
      if (sequence.current !== request) return;
      const document = readRankingFile(text);
      if ("boards" in document) {
        if (!workspace) throw new Error("未找到当前工作区，无法选择要恢复的榜单。");
        setSelection({ archive: document, workspace, check });
        return;
      }
      const project = await prepareRankingImport(document);
      check();
      if (sequence.current !== request) return;
      const candidate = library ? await prepareImport(library, bytes, project) : undefined;
      check();
      if (sequence.current !== request || candidate?.intent.chunks.length) return;
      await onImport(project, candidate);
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
    {library && checkError && <span role="alert">{checkError}</span>}
    {library && pending.length > 0 && <span id="ranking-import-pending" role="status">
      {pending.map(({ intent, verified, unavailable, ready }, index) =>
        <span key={intent.id} data-import-id={intent.id} data-import-digest={intent.digest}>
          {intent.source.slice(0, 10)} · {intent.originalSize} B · {new Date(intent.updatedAt).toLocaleString()} · {intent.submitted ? "回执待核对" : unavailable ? "暂存进度无法核对" : ready ? "已暂存，待确认" : "部分暂存，待恢复"}
          {!unavailable && intent.chunks.length > 0 && `（${verified}/${intent.chunks.length}）`}
          {ready ? <button id={index ? "ranking-import-confirm-" + index : "ranking-import-confirm"}
            type="button" disabled={disabled || reading} className={styles.chipBtn}
            onClick={async () => {
              setReading(true);
              onError("");
              try { await onImport(undefined, ready); }
              catch (issue) { onError(issue instanceof Error ? issue.message : String(issue)); }
              finally { setReading(false); }
            }}>{intent.submitted ? (ready.request ? "核对并重试" : "核对作品") : "确认导入"}</button> : unavailable ? " · 请检查工作库并重连" : " · 请重选原文件"}
        </span>)}
    </span>}
    {selection && <ArchivePicker {...selection} saveError={saveError} onCancel={() => setSelection(null)}
      onOpen={async project => {
        selection.check();
        if (await onImport(project)) setSelection(null);
      }} />}
    <input id={inputId} ref={fileRef} type="file" accept=".json,application/json" onChange={read} hidden />
  </>;
}
