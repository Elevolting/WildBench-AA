import { readDocumentFile } from "../../../../shared/document-text";
import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { checkArtworkImages } from "../../matrix-artwork";
import { joinedHeaders } from "../../work-session-headers";
import type { MatrixDraft } from "../../matrix-store";
import { readStudioIntervalMatrix } from "./studio-interval-work";
import styles from "../../builder.module.css";
import presetStyles from "../../preset-gallery.module.css";
import fieldStyles from "../../editor-fields.module.css";

/** This enters through joined Studio, not the ordinary portable import. */
export function StudioIntervalFileRestore({ library, blocked, createCopy, onError }: {
  library: string; blocked: boolean; createCopy: (draft: MatrixDraft) => Promise<boolean>; onError: (message: string) => void;
}) {
  const file = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null);
  const running = useRef(false);
  const [draft, setDraft] = useState<MatrixDraft>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  function stillJoined() { return joinedHeaders()["X-WildBench-Library"] === library && Boolean(dialog.current?.isConnected); }
  async function inspect(input: File) {
    if (running.current || blocked || !stillJoined()) return;
    running.current = true;
    setBusy(true);
    setIssue("");
    try {
      if (input.size > 8 * 1024 * 1024) throw new TypeError("区间恢复文件须小于 8 MiB。");
      const text = await readDocumentFile(input);
      const restored = readStudioIntervalMatrix(text);
      if (restored.artwork) await checkArtworkImages(restored.artwork);
      if (!stillJoined()) return;
      setDraft(restored);
      onError("");
      dialog.current?.showModal();
    } catch (error) {
      if (stillJoined()) onError("无法读取私有区间 v3 文件：" + (error instanceof Error ? error.message : String(error)));
    } finally { running.current = false; setBusy(false); }
  }
  async function restore() {
    if (!draft || blocked || running.current || !stillJoined()) return;
    running.current = true;
    setBusy(true);
    setIssue("");
    try {
      if (await createCopy(draft)) dialog.current?.close();
    } catch (error) {
      if (stillJoined()) setIssue(error instanceof Error ? error.message : String(error));
    } finally { running.current = false; setBusy(false); }
  }
  return <>
    <button id="studio-interval-import" type="button" className={styles.iconBtn} disabled={blocked || busy}
      onClick={() => file.current?.click()}><Upload size={14} /> 恢复区间 v3 JSON</button>
    <input id="studio-interval-import-file" type="file" ref={file} hidden accept=".json,application/json" onChange={event => {
      const picked = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (picked) void inspect(picked);
    }} />
    <dialog ref={dialog} id="studio-interval-import-review" aria-labelledby="studio-interval-import-title" className={presetStyles.presetDialog}
      onClose={() => setDraft(undefined)} onCancel={event => { if (running.current) event.preventDefault(); }}>
      {draft && <div className={fieldStyles.editorSection}>
        <h2 id="studio-interval-import-title">恢复区间原值 · {draft.spec.title}</h2>
        <p>{draft.spec.rows.length} 条原记录。保留原指标、稳定行列标识与原名次区间；此文件不证明原作品身份。</p>
        <p>仅在当前已加入的工作库新建副本，不替换原矩阵。</p>
        {issue && <p className={styles.error} role="alert">{issue}</p>}
        <div className={fieldStyles.toolRow}>
          <button type="button" className={styles.chipBtn} disabled={busy} onClick={() => dialog.current?.close()}>取消</button>
          <button id="studio-interval-import-copy" type="button" className={styles.presetApplyBtn} disabled={busy || blocked}
            onClick={() => void restore()}>作为独立区间作品恢复</button>
        </div>
      </div>}
    </dialog>
  </>;
}
