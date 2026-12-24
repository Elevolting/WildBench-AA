import { RotateCcw, Save } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { WorkspaceHeader, WorkspaceMain } from "../../workspace-header";
import type { useObservationPanel } from "./use-observation-panel";
import styles from "../../builder.module.css";
import paint from "./observation-panel.module.css";

type Session = Pick<ReturnType<typeof useObservationPanel>,
  "prefix" | "label" | "busy" | "pending" | "edits" | "displayed" | "error" | "badInput" | "report" |
  "refresh" | "run" | "hasChanges" | "working" | "cancel" | "setPage">;
type Range = { page: number; pages: number; start: number; end: number; total: number };

export function ObservationWorkspace({ state, children }: { state: Session; children: ReactNode }) {
  const { prefix, label, busy, displayed, badInput, error, report } = state;
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!badInput) return;
    const field = page.current?.querySelector<HTMLElement>('fieldset [aria-invalid="true"]');
    if (field && document.hasFocus()) {
      field.focus({ preventScroll: true });
      field.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }, [badInput]);

  return <WorkspaceMain className={styles.workspace}>
    <WorkspaceHeader current="studio" guardStudioExit showWorkVersion={false} actions={null}
      hasUnsavedChangesAction={state.hasChanges} commandBusyAction={state.working} />
    <div ref={page} id={prefix + "-protected"} className={paint.page} aria-busy={!!busy}
      data-id={displayed?.item.id} data-version={displayed?.item.version}>
      <header className={paint.head}>
        <div>
          <h1>{label}原始观测副本</h1>
          <p>私有副本{displayed && " · v" + displayed.item.version} · 保留原始记录，只编辑当前值</p>
        </div>
        <button id={prefix + "-refresh"} type="button" className={styles.iconBtn}
          disabled={!!busy || (state.edits.size > 0 && !state.pending)} onClick={state.refresh}>重新读回</button>
      </header>
      {error && <p id={prefix + "-issue"} className={styles.error} role="alert">{error}</p>}
      <p id={prefix + "-status"} role="status">{busy ? "核对中…" : report || (displayed || error ? "" : "正在核对已加入的工作库…")}</p>
      {children}
    </div>
  </WorkspaceMain>;
}

export function Pages({ prefix, label, page, pages, disabled, onChange }: {
  prefix: string; label: string; page: number; pages: number; disabled?: boolean; onChange(page: number): void;
}) {
  return <div className={paint.actions} role="group" aria-label={label}>
    <button type="button" id={prefix + "-previous-page"} className={styles.iconBtn} disabled={disabled || page === 0}
      onClick={() => onChange(page - 1)}>上一页</button>
    <select id={prefix + "-page"} value={page} disabled={disabled} aria-label={label}
      onChange={event => onChange(Number(event.currentTarget.value))}>
      {Array.from({ length: pages }, (_, index) => <option key={index} value={index}>第 {index + 1} / {pages} 页</option>)}
    </select>
    <button type="button" id={prefix + "-next-page"} className={styles.iconBtn} disabled={disabled || page + 1 >= pages}
      onClick={() => onChange(page + 1)}>下一页</button>
  </div>;
}

export function ObservationActions({ state, range }: { state: Session; range: Range }) {
  const { prefix, pending, busy, edits } = state;
  const disabled = Boolean(pending || busy);
  return <div className={paint.dock}>
    <nav aria-label="原始记录分页">
      <p id={prefix + "-page-range"} data-total-observations={range.total}>
        第 {range.start + 1}–{range.end} 条，共 {range.total} 条{edits.size > 0 && " · 已改 " + edits.size + " 条"}
      </p>
      <Pages prefix={prefix} label={state.label + "观测页"} page={range.page} pages={range.pages} onChange={state.setPage} />
    </nav>
    <div className={paint.actions}>
      {pending && <button type="button" id={prefix + "-verify-write"} className={styles.presetApplyBtn}
        disabled={!!busy} onClick={() => void state.run("verify")}>只读核对本次保存</button>}
      <button type="button" id={prefix + "-save"} className={styles.presetApplyBtn} disabled={disabled || !edits.size}
        onClick={() => void state.run("save")}><Save size={14} /> 保存修改</button>
      <button type="button" id={prefix + "-cancel"} className={styles.iconBtn} disabled={disabled || !edits.size}
        onClick={state.cancel}>取消修改</button>
      <button type="button" id={prefix + "-undo"} className={styles.iconBtn}
        disabled={disabled || !!edits.size || !state.displayed?.history.length}
        onClick={() => void state.run("undo")}><RotateCcw size={14} /> 撤销保存</button>
    </div>
    {state.badInput && <p className={paint.problem}>{state.badInput.message}</p>}
  </div>;
}
