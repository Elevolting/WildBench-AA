import { useEffect, useRef, useState } from "react";
import controls from "../builder.module.css";
import dialogs from "../editor-dialog.module.css";
import styles from "./library.module.css";

export type GalleryColumnDraft = {
  library: string; id: string; version: number; target: string;
  name: string; provider: string; sourcePosition: number; metric: string; value: string;
  defaultColor: string; color?: string; label?: string;
};

export function GalleryColumnEditor({ draft, error, onClose, onApply }: {
  draft: GalleryColumnDraft; error: string; onClose: () => void;
  onApply: (options: { label?: string; color?: string }) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [label, setLabel] = useState(draft.label ?? "");
  const [color, setColor] = useState(draft.color ?? draft.defaultColor);
  const [useColor, setUseColor] = useState(Boolean(draft.color));
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} id="gallery-column-dialog" className={`${dialogs.panel} ${controls.formControls} ${styles.columnEditor}`}
    aria-labelledby="gallery-column-title" aria-describedby="gallery-column-metric"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <form onSubmit={(event) => { event.preventDefault(); onApply({
      ...(label.trim() ? { label } : {}), ...(useColor ? { color } : {}),
    }); }}>
      <h2 id="gallery-column-title">编辑柱子外观</h2>
      <p><strong>{draft.name}</strong> · {draft.provider} · 原表第 {draft.sourcePosition} 行</p>
      <p id="gallery-column-metric">{draft.metric} · {draft.value}。仅调整显示，原名称、分数和来源保持不变。</p>
      <label>显示标签<input id="gallery-column-label" type="text" autoFocus value={label} maxLength={80}
        onChange={(e) => setLabel(e.target.value)} placeholder="留空使用原模型名称" /></label>
      <label><input id="gallery-column-override" type="checkbox" checked={useColor} onChange={(e) => setUseColor(e.target.checked)} /> 使用自定义柱色</label>
      <label>柱色<input id="gallery-column-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} disabled={!useColor} /></label>
      {error && <p role="alert">{error}</p>}
      <div className={dialogs.actions}>
        <button id="gallery-column-cancel" type="button" onClick={onClose}>取消</button>
        <button id="gallery-column-apply" type="submit">应用柱子样式</button>
      </div>
    </form>
  </dialog>;
}
