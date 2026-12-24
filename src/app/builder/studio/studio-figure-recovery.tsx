import { useEffect, useMemo, useState } from "react";
import type { FigureStyle } from "../../../shared/figure-style";
import type { ConfirmedFigureUndo } from "../figure-undo";
import { downloadJson } from "../download-json";
import { onBoardAction, preventRepeatedBoardAction } from "../board-action";
import styles from "../builder.module.css";
import {
  draftPrefix, figureHints, figureStatus, forgetFigure, pendingFigures, stageFigure, storageIssue,
  verifyFigure, type FigureRecovery, type FigureScope,
} from "./figure-recovery";

export function useFigureRecovery(scope?: FigureScope) {
  const [revision, change] = useState(0);
  const [confirmedUndo, record] = useState<ConfirmedFigureUndo>();
  const [warning, warn] = useState("");
  const { library, kind, id, version } = scope ?? {};
  function refresh() { change(n => n + 1); }
  useEffect(() => {
    if (!library) return;
    function update(event: StorageEvent) {
      if (event.key === null || event.key.startsWith(draftPrefix)) refresh();
    }
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, [library]);
  const { items, issue } = useMemo(() => {
    const source = library && kind && id && version ? { library, kind, id, version } : undefined;
    return { ...pendingFigures(source), revision };
  }, [revision, library, kind, id, version]);
  function stage(before?: FigureStyle, after?: FigureStyle) {
    if (!scope || !scope.version) return;
    const entry = stageFigure(scope, before, after);
    warn(entry.raw ? "" : storageIssue);
    refresh();
    return entry;
  }
  function finish(edit: FigureRecovery) {
    if (!forgetFigure(edit)) warn("本机待核样式已变化或未能移除，请重新核对。");
    refresh();
  }
  // Called only on a verified active receipt; discard and explicit clear use finish alone.
  function complete(edit: FigureRecovery) {
    const { kind, library, id, version, operationId, before, after } = edit.intent;
    record({ workKey: kind + ":" + id, libraryId: library, version: version + 1, operationId,
      before: before ?? undefined, after: after ?? undefined });
    if (!edit.raw) warn("");
    finish(edit);
  }
  return { scope, items, issue: warning || issue, warn, stage, finish, complete, confirmedUndo, refresh };
}

export function PendingFigureNotice({ recovery, saved, busy, retry, active, clear }: {
  recovery: ReturnType<typeof useFigureRecovery>;
  saved?: FigureStyle;
  busy: boolean;
  active?: FigureRecovery;
  clear?: (entry: FigureRecovery) => void;
  retry: (entry: FigureRecovery) => void;
}) {
  const { scope, items, issue, finish, warn, refresh } = recovery;
  if (!scope) return null;
  function guard(item: FigureRecovery, act: () => void) {
    try { verifyFigure(item); act(); }
    catch (error) {
      warn(error instanceof Error ? error.message : "暂存已变化，请重新核对。");
      refresh();
    }
  }
  const pending = items.filter(item => item.intent.operationId !== active?.intent.operationId);
  const hints = figureHints(pending);
  return <>
    {issue && <p role="alert" className={styles.error}>{issue}</p>}
    {pending.map(item => {
      const { intent } = item;
      const hint = hints.get(item);
      const prefix = hint ? hint.label + "。\n" : "";
      const filename = hint ? "pending-figure-style-" + hint.code + ".json" : "pending-figure-style.json";
      const status = figureStatus(item, scope, saved);
      return <div key={intent.operationId} role="status" className={`${styles.notice} ${styles.recoverFigures}`}
        data-testid="studio-figure-recovery" data-draft-code={hint?.code}
        data-status={status} data-version={intent.version} data-work={intent.id} data-attempt={intent.operationId}
        onKeyDown={preventRepeatedBoardAction}>
        <span>{hint && <strong>{hint.label}</strong>}本机待核样式 · v{intent.version} · {new Date(intent.updatedAt).toLocaleString()}。
          {status === "same" ? "当前样式已一致，不重复写入。" : status === "retry" ?
            "未自动应用，请核对后重试。" : "作品或样式已变化，不能覆盖。"}
        </span>
        <div role="group" aria-label={hint?.label ?? "待核样式操作"}>
          <button type="button" className={styles.chipBtn} data-testid="studio-figure-download"
            onClick={onBoardAction(() => guard(item, () => downloadJson(JSON.stringify(intent.after ?? { restoreDefault: true }, null, 2),
              filename)))}>下载待核样式</button>
          {status === "retry" && <button type="button" disabled={busy} className={styles.chipBtn} data-testid="studio-figure-retry"
            onClick={onBoardAction(() => {
              if (!window.confirm(prefix + `向当前作品 v${intent.version} ${intent.after ? "重试应用此条样式" : "重试恢复默认样式"}？不会替换作品数据。`)) return;
              guard(item, () => retry(item));
            })}>核对并重试样式</button>}
          <button type="button" disabled={busy} className={styles.chipBtn} data-testid="studio-figure-clear"
            onClick={onBoardAction(() => {
              if (window.confirm(prefix + "仅清除此条本机待核样式？不改变已保存作品。")) guard(item, () => (clear ?? finish)(item));
            })}>清除此条暂存</button>
        </div>
      </div>;
    })}
  </>;
}
