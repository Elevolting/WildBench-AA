import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { readMatrixDocument } from "./studio/_matrix/matrix-documents";
import { serializeMatrixFile, type MatrixDraft } from "./matrix-store";
import { downloadJson } from "./download-json";
import styles from "./builder.module.css";

export function MatrixFileControls({ blocked, creating, draftForExport, createCopy, onError }: {
  creating: boolean;
  blocked?: boolean;
  draftForExport: () => MatrixDraft;
  createCopy: (draft: MatrixDraft) => Promise<boolean>;
  onError: (message: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState<MatrixDraft | null>(null);
  const [copyError, setCopyError] = useState("");
  const [busy, setBusy] = useState(false);
  async function openFile(file: File) {
    setBusy(true);
    try {
      const draft = await readMatrixDocument(await file.text());
      if (!dialog.current?.isConnected) return;
      setPending(draft);
      setCopyError("");
      onError("");
      dialog.current?.showModal();
    } catch (error) {
      if (dialog.current?.isConnected) onError(`无法导入「${file.name}」。${error instanceof Error ? error.message : String(error)}`);
    } finally { setBusy(false); }
  }
  async function importCopy() {
    if (!pending) return;
    setBusy(true);
    setCopyError("");
    try {
      if (await createCopy(pending)) dialog.current?.close();
    } catch (error) {
      setCopyError(`无法保存新作品。${error instanceof Error ? error.message : String(error)}`);
    } finally { setBusy(false); }
  }
  return <>
    <button id="studio-matrix-export-project" disabled={blocked} type="button" className={styles.iconBtn} onClick={event => {
      if (event.detail > 1) return;
      try {
        downloadJson(serializeMatrixFile(draftForExport()), "wildbench-matrix.json");
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
      }
    }}><Download size={14} /> 导出可编辑矩阵</button>
    <button id="studio-matrix-import-project" type="button" className={styles.iconBtn} disabled={busy || creating}
      onClick={() => fileRef.current?.click()}><Upload size={14} /> 导入矩阵</button>
    <input id="studio-matrix-project-file" ref={fileRef} hidden type="file" accept=".json,application/json" onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void openFile(file);
    }} />
    <dialog id="studio-matrix-import-preview" ref={dialog} aria-labelledby="studio-matrix-import-title"
      className={styles.presetDialog} onCancel={event => { if (busy) event.preventDefault(); }} onClose={() => setPending(null)}>
      {pending && <div className={styles.editorSection}>
        <h2 id="studio-matrix-import-title">{pending.spec.title}</h2>
        <p>{pending.spec.rows.length} 行模型 · {pending.spec.measures.length} 列指标
          {pending.artwork && pending.artwork.entries.length > 0 && ` · ${pending.artwork.entries.length} 项作品配色与图标`}</p>
        {pending.artwork?.entries.some(entry => entry.name) && <small id="studio-matrix-import-artwork">
          作品中的图标和模型卡配色按模型名与厂商匹配。修改其中一项后，将按新名称和厂商重新匹配。
        </small>}
        {copyError && <p id="studio-matrix-import-error" className={styles.error} role="alert">{copyError}</p>}
        <div className={styles.toolRow}>
          <button id="studio-matrix-import-cancel" type="button" className={styles.chipBtn} disabled={busy || creating} onClick={() => dialog.current?.close()}>取消</button>
          <button id="studio-matrix-import-copy" type="button" className={styles.presetApplyBtn} disabled={busy || creating} onClick={importCopy}>作为新作品打开</button>
        </div>
      </div>}
    </dialog>
  </>;
}
