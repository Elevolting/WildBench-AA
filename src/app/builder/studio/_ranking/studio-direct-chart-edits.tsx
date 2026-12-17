import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { RANKING_CHART_LABEL_LIMIT, type RankedModel } from "../../../../shared/ranking";
import styles from "../../builder.module.css";
import direct from "./studio-direct-chart-edits.module.css";
import { editRankingRow } from "./studio-ranking-session";
import type { StudioRankingEditor } from "./studio-ranking-editor";

const titleLimit = 100;

type TitleDraft = { scope: string; original: string; text: string };
type RowDraft = { scope: string; id: string; name: string; provider: string; endpoint?: string; serviceTier?: string; originalColor?: string; originalLabel?: string;
  color?: string; label: string; painted: string; covered: boolean };

function rowSnapshot(r: RankedModel, scope: string, rowId: string, painted: string, covered: boolean): RowDraft {
  return { scope, id: rowId, name: r.name, provider: r.provider, endpoint: r.endpoint, serviceTier: r.serviceTier, originalColor: r.customColor, originalLabel: r.visualLabel,
    color: r.customColor, label: r.visualLabel ?? "", painted, covered };
}

function restoreFocus(target: Element | null, fallback: string) {
  requestAnimationFrame(() => {
    const next = target?.isConnected ? target : document.getElementById(fallback);
    if (next instanceof HTMLElement || next instanceof SVGElement) next.focus({ preventScroll: true });
  });
}

export function useStudioDirectChartEdits(editor: StudioRankingEditor, coveredColors: ReadonlySet<string>) {
  const scope = JSON.stringify([editor.numberScope()?.library ?? null, editor.activeBoard.id]);
  const [title, setTitle] = useState<TitleDraft | null>(null);
  const [row, setRow] = useState<RowDraft | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const launch = useRef<Element | null>(null);
  const titleField = useRef<HTMLTextAreaElement>(null);
  const rowField = useRef<HTMLInputElement>(null);
  const committing = useRef(false);
  const activeTitle = title?.scope === scope ? title : null;
  const activeRow = row?.scope === scope ? row : null;

  const titleOpen = Boolean(activeTitle);
  useLayoutEffect(() => { if (titleOpen) titleField.current?.focus(); }, [titleOpen]);

  useLayoutEffect(() => {
    const panel = dialog.current;
    if (activeRow && panel && !panel.open) {
      panel.showModal();
      rowField.current?.focus();
    } else if (!activeRow && panel?.open) panel.close();
  }, [activeRow]);

  function openTitle(trigger: Element | null = document.getElementById("studio-edit-direct-title")) {
    if (committing.current || activeRow || activeTitle) return;
    const original = editor.currentDataset().title;
    launch.current = trigger;
    setError("");
    setTitle({ scope, original, text: original });
  }

  function closeTitle() {
    setTitle(null);
    setError("");
    restoreFocus(launch.current, "studio-edit-direct-title");
  }

  function openRow(id: string, trigger: Element, paintedColor: string) {
    if (committing.current || activeTitle || activeRow) return;
    const target = editor.currentDataset().models.find(item => item.rowId === id);
    if (!target) return;
    launch.current = trigger;
    setError("");
    setRow(rowSnapshot(target, scope, id, paintedColor, coveredColors.has(id)));
  }

  function closeRow() {
    setRow(null);
    setError("");
    restoreFocus(launch.current, "studio-ranking-preview");
  }

  function cancelRow() {
    if (dialog.current?.open) dialog.current.close();
    else closeRow();
  }

  function reopenCheck() {
    return JSON.stringify([editor.numberScope()?.library ?? null, editor.latestStore().activeId]) === scope;
  }

  async function write(action: () => Promise<boolean>, success: () => void) {
    if (committing.current) return;
    committing.current = true;
    setBusy(true);
    setError("");
    try {
      if (await action()) success();
      else setError("未保存。请核对作品保存状态，必要时先保全未保存稿。");
    } catch (issue) { setError(issue instanceof Error ? issue.message : String(issue)); }
    finally { committing.current = false; setBusy(false); }
  }

  function applyTitle(event: FormEvent) {
    event.preventDefault();
    if (!activeTitle || committing.current) return;
    const next = activeTitle.text.trim();
    if (!next || next.length > titleLimit) { setError("请输入 1 到 100 个字符的标题。"); return; }
    if (!reopenCheck() || editor.currentDataset().title !== activeTitle.original) {
      setError("标题已被其他操作更新。请取消后重新选择。"); return;
    }
    if (next === activeTitle.original) { closeTitle(); return; }
    void write(() => editor.patchDataset({ title: next }), closeTitle);
  }

  function applyRow(event: FormEvent) {
    event.preventDefault();
    if (!activeRow || committing.current) return;
    const current = editor.currentDataset();
    const target = current.models.find(item => item.rowId === activeRow.id);
    if (!reopenCheck() || !target || target.name !== activeRow.name || target.provider !== activeRow.provider ||
      target.endpoint !== activeRow.endpoint || target.serviceTier !== activeRow.serviceTier ||
      target.visualLabel !== activeRow.originalLabel || target.customColor !== activeRow.originalColor ||
      activeRow.covered !== coveredColors.has(activeRow.id)) {
      setError("这根柱子的所属行或外观已更新。请取消后重新选择。"); return;
    }
    const label = activeRow.label.trim() || undefined;
    if ((label?.length ?? 0) > RANKING_CHART_LABEL_LIMIT || /[\r\n]/.test(label ?? "")) {
      setError(`图上标签须为单行且不超过 ${RANKING_CHART_LABEL_LIMIT} 个字符。`); return;
    }
    if (activeRow.color !== undefined && !/^#[0-9a-f]{6}$/i.test(activeRow.color)) {
      setError("柱色需要六位十六进制颜色。"); return;
    }
    const color = activeRow.covered ? target.customColor : activeRow.color;
    if (label === target.visualLabel && color === target.customColor) { cancelRow(); return; }
    const models = editRankingRow(current, activeRow.id, { visualLabel: label, customColor: color });
    void write(() => editor.patchDataset({ models }), cancelRow);
  }

  const dialogNode = <dialog ref={dialog} className={direct.dialog} aria-labelledby="studio-direct-row-heading"
    onClose={closeRow} onCancel={event => { if (committing.current) event.preventDefault(); }}>
    {activeRow && <form onSubmit={applyRow}>
      <h3 id="studio-direct-row-heading">编辑柱子外观</h3>
      <span className={direct.hint}>{activeRow.name} · {activeRow.provider} · 行 {activeRow.id.slice(-10)}</span>
      <label>图上标签
        <input ref={rowField} value={activeRow.label} maxLength={RANKING_CHART_LABEL_LIMIT}
          placeholder="留空使用原模型名" onChange={event => setRow({ ...activeRow, label: event.currentTarget.value })} />
      </label>
      <label htmlFor="studio-direct-row-color">柱色</label>
      <div className={direct.palette}>
        <input type="color" id="studio-direct-row-color" disabled={activeRow.covered} value={activeRow.color ??
          (/^#[0-9a-f]{6}$/i.test(activeRow.painted) ? activeRow.painted : "#7c3aed")}
          onChange={event => setRow({ ...activeRow, color: event.currentTarget.value })} />
        <button type="button" className={styles.chipBtn} disabled={activeRow.covered || !activeRow.color}
          onClick={() => setRow({ ...activeRow, color: undefined })}>恢复默认色</button>
      </div>
      <small className={direct.hint}>{activeRow.covered ? "此柱颜色受作品样式覆盖；可在样式编辑中调整。" : "仅改变图上文字和颜色，不修改模型名称或分数。"}</small>
      {error && <p role="alert">{error}</p>}
      <div className={direct.actions}>
        <button type="button" className={styles.chipBtn} disabled={busy} onClick={cancelRow}>取消</button>
        <button type="submit" className={styles.presetApplyBtn} disabled={busy}>应用到该柱</button>
      </div>
    </form>}
  </dialog>;

  function titleNode(titleVisual: ReactNode) {
    return <div className={direct.anchor} onDoubleClick={event => {
      if (event.target instanceof Element && event.target.closest("h2")) openTitle();
    }}>
      {titleVisual}
      {activeTitle && <form className={direct.titleEditor} data-export-exclude="true" aria-label="图上标题编辑" onSubmit={applyTitle}
        onKeyDown={event => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229 || committing.current) return;
          event.stopPropagation(); closeTitle();
        }}>
        <label htmlFor="studio-direct-title-text">图表标题</label>
        <textarea ref={titleField} id="studio-direct-title-text" rows={2} maxLength={titleLimit} value={activeTitle.text}
          onChange={event => setTitle({ ...activeTitle, text: event.currentTarget.value })} />
        {error && <p role="alert">{error}</p>}
        <div className={direct.actions}>
          <button className={styles.chipBtn} type="button" disabled={busy} onClick={closeTitle}>取消</button>
          <button className={styles.presetApplyBtn} type="submit" disabled={busy}>保存标题</button>
        </div>
      </form>}
    </div>;
  }

  return { openTitle, openRow, titleNode, dialog: dialogNode };
}
