import { useState } from "react";
import { forgetProvider, readProviders } from "./provider-recovery";
import { ActionBackups } from "./_catalog/action-backups";
import { DescriptionFallback } from "./_catalog/description-fallback";
import { catalogState, useCatalogState, refreshCatalog, undoCatalog } from "./joined-catalog";
import { downloadJson } from "./download-json";
import { saveFeedback } from "./save-feedback";
import { useUnsavedWarning } from "./use-unsaved-warning";
import { Download, RefreshCw, Undo2 } from "lucide-react";
import { pinWorkDestination } from "./work-session-headers";
import styles from "./builder.module.css";
import panel from "./model-library.module.css";

export function JoinedCatalogControls({ disabled }: { disabled?: boolean }) {
  const state = useCatalogState();
  useUnsavedWarning(!!state?.pending || !!state?.recovery);
  if (!state) return null;
  const status = state.pending ? "saving" : state.conflict ? "conflict" : state.error ? "failed" : "saved";
  const manualRefresh = state.pending && state.readFeedback === "manual-refresh";
  const reading = manualRefresh || (state.pending && state.readFeedback === "reading");
  // Keep the original pending and receipt states for every other operation.
  const feedback = saveFeedback(reading ? "loading" : status === "saving" ? "busy" : state.receiptUnknown ? "failed" :
    status === "saved" && (!state.modelId || !state.version) ? "idle" : status, {
    review: state.receiptUnknown || Boolean(state.recovery),
  });
  return <div className={`${styles.workTools} ${panel.catalogTools}`}>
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
      {reading ? "正在读取模型和厂商…" : state.pending ? feedback.caption + "（保存或读取）" :
        state.error ? (state.readFeedback === "read-failed" ? "读取失败" : feedback.caption) + " · " + state.error :
        (state.modelId ? "模型卡库 · v" + state.version : "仅厂商资料") + (feedback.caption ? " · " + feedback.caption : "")}
    </span>{" "}
    <button type="button" className={styles.iconBtn} id="joined-catalog-refresh" disabled={disabled || (state.pending && !manualRefresh)}
      aria-disabled={manualRefresh || undefined} aria-busy={manualRefresh || undefined}
      style={manualRefresh ? { cursor: "progress" } : undefined}
      onKeyDown={event => {
        if ((event.key === "Enter" || event.key === " ") && (state.pending || event.repeat)) event.preventDefault();
      }} onClick={event => {
        if (disabled || state.pending || event.detail > 1) return;
        if (!state.recovery || window.confirm("重新读取将清除待下载的冲突稿，确认继续？")) {
          void refreshCatalog(undefined, "button").catch(() => {});
        }
      }}><RefreshCw size={14} /> 刷新模型和厂商</button>{" "}
    <button type="button" className={styles.iconBtn} id="joined-catalog-undo" disabled={disabled || state.pending || !state.undo || !!state.recovery}
      onClick={event => {
        const button = event.currentTarget;
        const current = pinWorkDestination(state.library);
        const restore = document.activeElement === button && state.undo?.id === state.modelId;
        void undoCatalog().catch(() => {}).then(() => {
          if (!restore) return;
          requestAnimationFrame(() => {
            if (!button.isConnected || !current() || catalogState()?.library !== state.library ||
                (document.activeElement !== document.body && document.activeElement !== button)) return;
            const target = button.disabled ? document.getElementById("joined-catalog-status") : button;
            target?.focus({ preventScroll: true });
          });
        });
      }}><Undo2 size={14} /> 撤销上次修改</button>{" "}
    <button type="button" className={styles.iconBtn} id="joined-catalog-export" disabled={state.pending || !state.modelId || !!state.error}
      title={state.error ? "请先核对待稿或刷新模型卡库后再导出。" : undefined}
      onClick={() => downloadJson(state.models, state.modelId + "-v" + state.version + ".json")}><Download size={14} /> 导出模型卡</button>
    {state.recovery && <button type="button" className={styles.iconBtn} id="joined-catalog-recovery"
      onClick={() => downloadJson(state.recovery, "catalog-unsaved.json")}>下载未保存稿</button>}
    {!state.pending && <ProviderBackups key={state.library + "." + state.batch}
      library={state.library} batch={state.batch} />}
    {!state.pending && state.modelId && <ActionBackups key={state.library + "." + state.modelId + "." + state.batch}
      library={state.library} id={state.modelId} batch={state.batch || undefined} />}
    {!disabled && !state.batch && state.modelId === "workspace-models" && !state.pending &&
      <DescriptionFallback key={state.library} library={state.library} />}
  </div>;
}

function ProviderBackups({ library, batch }: { library: string; batch: string }) {
  const [records, setRecords] = useState(() => readProviders(library, batch));
  if (!records.list.length && !records.issue) return null;
  const labels = { create: "新建", remove: "移除", alias: "别名", color: "颜色", logo: "图标", undo: "撤销" };
  return <details id="joined-provider-backups">
    <summary>待核对的厂商操作（{records.list.length}）</summary>
    <p>只供下载核对，不会自动重放。移除记录不是厂商备份。</p>
    {records.issue && <p role="alert">{records.issue}</p>}
    {records.list.map(file => <div key={file.entry.operationId} data-provider-field={file.entry.field}>
      {file.entry.name} · {labels[file.entry.field]} · v{file.entry.baseVersion} · {file.entry.operationId.slice(-8)}{" "}
      <button type="button" data-provider-download="" onClick={() =>
        downloadJson(file.raw, "provider-" + file.entry.field + "-intent.json")}>下载厂商待稿</button>{" "}
      <button type="button" onKeyDown={event => {
        if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
      }} onClick={event => {
        if (event.detail > 1 || !window.confirm("只清除这条本地厂商待稿，不修改工作库。确认清除？")) return;
        try {
          forgetProvider(file);
          setRecords(readProviders(library, batch));
        } catch (issue) { setRecords({ ...records, issue: String(issue) }); }
      }}>清除此条待稿</button>
    </div>)}
  </details>;
}
