import { downloadButton } from "./studio-copy-button";
import { readDocumentFile } from "../../shared/document-text";
import { joinedHeaders, pinWorkVisit } from "./work-session-headers";
import { useLayoutEffect, useRef, useState, type MouseEventHandler } from "react";
import { Download, Upload } from "lucide-react";
import { readMatrixDocument } from "./studio/_matrix/matrix-documents";
import type { MatrixDraft } from "./matrix-store";
import styles from "./builder.module.css";
import presetStyles from "./preset-gallery.module.css";
import fieldStyles from "./editor-fields.module.css";

export function MatrixFileControls({ blocked, exportPending, creating, onExport, createCopy, onError }: {
  creating: boolean;
  blocked: boolean;
  exportPending: string | null;
  onExport: MouseEventHandler<HTMLButtonElement>;
  createCopy: (draft: MatrixDraft) => Promise<boolean>;
  onError: (message: string) => void;
}) {
  const opener = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState<MatrixDraft | null>(null);
  const [copyError, setCopyError] = useState("");
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    if (pending && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [pending]);
  async function openFile(file: File) {
    setBusy(true);
    try {
      const check = pinWorkVisit(joinedHeaders()["X-WildBench-Library"]);
      const draft = await readMatrixDocument(await readDocumentFile(file));
      check();
      if (draft.privateHandoff) throw new TypeError("私有交接作品不能作为普通矩阵副本导入，请在作品中心使用私有交接专用入口。");
      if (!dialog.current?.isConnected) return;
      setPending(draft);
      setCopyError("");
      onError("");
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
    <button {...downloadButton("studio-matrix-export-project", exportPending, blocked)} type="button" className={styles.iconBtn}
      onClick={onExport}><Download size={14} /> 导出可编辑矩阵</button>
    <button id="studio-matrix-import-project" ref={opener} aria-haspopup="dialog" aria-expanded={Boolean(pending)} type="button" className={styles.iconBtn} disabled={busy || creating}
      onClick={() => fileRef.current?.click()}><Upload size={14} /> 导入矩阵</button>
    <input id="studio-matrix-project-file" ref={fileRef} hidden type="file" accept=".json,application/json" onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void openFile(file);
    }} />
    <dialog id="studio-matrix-import-preview" ref={dialog} aria-labelledby="studio-matrix-import-title"
      className={presetStyles.presetDialog} onCancel={event => { if (busy) event.preventDefault(); }} onClose={() => {
        setPending(null);
        const button = opener.current;
        requestAnimationFrame(() => {
          if (button?.isConnected && !button.disabled && document.activeElement === document.body) button.focus();
        });
      }}>
      {pending && <div className={fieldStyles.editorSection}>
        <h2 id="studio-matrix-import-title">{pending.spec.title}</h2>
        <p>{pending.spec.rows.length} 行模型 · {pending.spec.measures.length} 列指标
          {pending.artwork && pending.artwork.entries.length > 0 && ` · ${pending.artwork.entries.length} 项作品配色与图标`}</p>
        {pending.artwork?.entries.some(entry => entry.name) && <small id="studio-matrix-import-artwork">
          作品中的图标和模型卡配色按模型名与厂商匹配。修改其中一项后，将按新名称和厂商重新匹配。
        </small>}
        {copyError && <p id="studio-matrix-import-error" className={styles.error} role="alert">{copyError}</p>}
        <div className={fieldStyles.toolRow}>
          <button id="studio-matrix-import-cancel" type="button" className={styles.chipBtn} disabled={busy || creating} onClick={() => dialog.current?.close()}>取消</button>
          <button id="studio-matrix-import-copy" type="button" className={styles.presetApplyBtn} disabled={busy || creating} onClick={importCopy}>作为新作品打开</button>
        </div>
      </div>}
    </dialog>
  </>;
}
