import { useState } from "react";
import { framePresets, type FigureFrame } from "../../shared/figure-frame";
import { readFrameShelf, updateFrameShelf, type FrameShelf } from "./figure-frame-presets";
import styles from "./figure-frame-editor.module.css";

export function loadFrameShelf(libraryId: string | undefined) {
  try {
    return { shelf: readFrameShelf(libraryId), notice: "" };
  } catch (error) {
    return { shelf: undefined, notice: error instanceof Error ? error.message : "无法读取个人外框。" };
  }
}

type ShelfOptions = {
  libraryId?: string;
  initial?: FrameShelf;
  signal: AbortSignal;
  validDraft: FigureFrame | null;
  setNotice: (text: string) => void;
  onPreset: (frame: FigureFrame) => void;
};

export function useFrameShelf({ libraryId, initial, signal, validDraft, setNotice, onPreset }: ShelfOptions) {
  const [shelf, setShelf] = useState(initial);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const chosen = shelf?.items.find(item => item.id === selected);
  const items = [...framePresets, ...(shelf?.items ?? [])];
  const options = [{ value: "", label: "当前设置" }, ...items.map(item => ({
    value: item.id, label: item.name + (item.frame.tableOnly ? "（仅表格）" : ""),
  }))];

  function refresh() {
    const fresh = loadFrameShelf(libraryId);
    setShelf(fresh.shelf);
    setNotice(fresh.notice);
    setDeleting(false);
    if (selected && ![...framePresets, ...(fresh.shelf?.items ?? [])].some(item => item.id === selected)) setSelected("");
  }

  function choose(next: string) {
    const item = items.find(entry => entry.id === next);
    setSelected(next);
    setDeleting(false);
    if (!item) return;
    onPreset(item.frame);
    setName(shelf?.items.some(entry => entry.id === item.id) ? item.name : "");
  }

  const canSavePreset = !!validDraft && (!validDraft.tableOnly || !!(validDraft.table || validDraft.tableType || validDraft.tableDecoration || validDraft.rankTint));
  async function savePreset(type: "add" | "rename" | "delete") {
    if (!shelf || busy || (type === "add" ? !canSavePreset : !chosen)) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await updateFrameShelf(shelf, type === "add"
        ? { type, name, frame: validDraft! }
        : type === "delete" ? { type, id: chosen!.id } : { type, id: chosen!.id, name },
        () => !signal.aborted ? libraryId : "\0closed");
      if (signal.aborted) return;
      setShelf(result.shelf);
      setSelected(type === "delete" ? "" : result.id);
      if (type === "delete") setName("");
      setDeleting(false);
      setNotice(type === "delete" ? "已删除个人外框，已应用的作品不变。" : "已保存到个人外框，作品未修改。");
    } catch (error) {
      if (!signal.aborted) setNotice(error instanceof Error ? error.message : "无法保存个人外框。");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  return { options, selected, choose, cancelDelete: () => setDeleting(false),
    actions: { name, setName, busy, deleting, setDeleting, canSavePreset, savePreset, refresh,
      hasShelf: !!shelf, hasSelection: !!chosen, tableOnly: !!validDraft?.tableOnly } };
}

export function FrameShelfActions({ name, setName, busy, deleting, setDeleting, canSavePreset, savePreset,
  refresh, hasShelf, hasSelection, tableOnly }: ReturnType<typeof useFrameShelf>["actions"]) {
  return <>
    <label className={styles.full}>个人外框名称
      <input data-testid="frame-preset-name" value={name} maxLength={48} onChange={event => { setName(event.currentTarget.value); setDeleting(false); }} />
    </label>
    <div className={styles.full + " " + styles.actions}>
      <button type="button" data-testid="frame-preset-save" onClick={() => void savePreset("add")} disabled={!hasShelf || busy || !name.trim() || !canSavePreset}>{tableOnly ? "另存表格预设" : "另存个人外框"}</button>
      {tableOnly && !canSavePreset && <small>本作品的具体列序、简称和列宽不会随预设复制，可另存表格密度、文字样式、格线底色或色阶。</small>}
      {hasSelection && <button type="button" onClick={() => void savePreset("rename")} disabled={busy || !name.trim()}>改名</button>}
      {hasSelection && <button type="button" disabled={busy} onClick={() => deleting ? void savePreset("delete") : setDeleting(true)}>
        {deleting ? "确认删除个人外框" : "删除个人外框"}
      </button>}
      <button type="button" onClick={refresh} disabled={busy}>刷新个人外框</button>
    </div>
  </>;
}
