import { ActionBackups } from "./_catalog/action-backups";
import { DescriptionFallback } from "./_catalog/description-fallback";
import { catalogState, useCatalogState, refreshCatalog, undoCatalog } from "./joined-catalog";
import { downloadJson } from "./download-json";
import { saveFeedback } from "./save-feedback";
import { useUnsavedWarning } from "./use-unsaved-warning";
import styles from "./builder.module.css";

export function JoinedCatalogControls({ disabled }: { disabled?: boolean }) {
  const state = useCatalogState();
  useUnsavedWarning(!!state?.pending || !!state?.recovery);
  if (!state) return null;
  const status = state.pending ? "saving" : state.conflict ? "conflict" : state.error ? "failed" : "saved";
  // Directory refresh and writes share the same pending flag. An editor's
  // own input or recovery belongs to its card, not every card in the catalog.
  const feedback = saveFeedback(status === "saving" ? "busy" : state.receiptUnknown ? "failed" :
    status === "saved" && (!state.modelId || !state.version) ? "idle" : status, {
    review: state.receiptUnknown || Boolean(state.recovery),
  });
  return <div className={styles.notice}>
    {(state.sources.length > 0 || state.batch) && <label>资料来源{" "}
      <select id="joined-catalog-select" value={state.batch} className={styles.toolSelect}
        disabled={disabled || state.pending} onChange={event => {
          if (!state.recovery || window.confirm("切换将清除待下载的冲突稿，确认继续？")) {
            void refreshCatalog(event.target.value).catch(() => {});
          }
        }}>
        <option value="">默认资料</option>
        {state.sources.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>{" "}
    </label>}
    <span id="joined-catalog-status" data-id={state.modelId} data-version={state.version} data-state={status} role="status" tabIndex={-1} {...feedback.attributes}>
      {state.pending ? feedback.caption + "（保存或读取）" : state.error ? feedback.caption + " · " + state.error :
        (state.modelId ? "模型卡库 · v" + state.version : "仅厂商资料") + (feedback.caption ? " · " + feedback.caption : "")}
    </span>{" "}
    <button type="button" id="joined-catalog-refresh" disabled={disabled || state.pending} onClick={() => {
      if (!state.recovery || window.confirm("重新读取将清除待下载的冲突稿，确认继续？")) void refreshCatalog().catch(() => {});
    }}>刷新模型和厂商</button>{" "}
    <button type="button" id="joined-catalog-undo" disabled={disabled || state.pending || !state.undo || !!state.recovery}
      onClick={event => {
        const button = event.currentTarget;
        const restore = document.activeElement === button && state.undo?.id === state.modelId;
        void undoCatalog().catch(() => {}).then(() => {
          if (!restore) return;
          requestAnimationFrame(() => {
            if (!button.isConnected || catalogState()?.library !== state.library ||
                (document.activeElement !== document.body && document.activeElement !== button)) return;
            const target = button.disabled ? document.getElementById("joined-catalog-status") : button;
            target?.focus({ preventScroll: true });
          });
        });
      }}>撤销上次修改</button>{" "}
    <button type="button" id="joined-catalog-export" disabled={state.pending || !state.modelId || !!state.error}
      title={state.error ? "请先核对待稿或刷新模型卡库后再导出。" : undefined}
      onClick={() => downloadJson(state.models, state.modelId + "-v" + state.version + ".json")}>导出模型卡</button>
    {state.recovery && <button type="button" id="joined-catalog-recovery"
      onClick={() => downloadJson(state.recovery, "catalog-unsaved.json")}>下载未保存稿</button>}
    {!state.pending && state.modelId && <ActionBackups key={state.library + "." + state.modelId + "." + state.batch}
      library={state.library} id={state.modelId} batch={state.batch || undefined} />}
    {!disabled && !state.batch && state.modelId === "workspace-models" && !state.pending &&
      <DescriptionFallback key={state.library} library={state.library} />}
  </div>;
}
