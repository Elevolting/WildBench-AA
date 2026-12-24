import { useState } from "react";
import { preventRepeatedBoardAction } from "../board-action";
import { saveFeedback } from "../save-feedback";
import builderStyles from "../builder.module.css";
import { type useProviderLogoWrites } from "../use-provider-logo-writes";
import { type LibraryCard } from "./chart-library-session";
import { GalleryCombinationWorks } from "./gallery-combination-works";
import styles from "./library.module.css";
import type { joinedCharts } from "./joined-charts";
import type { useGalleryQuickEdit } from "./use-gallery-quick-edit";

type JoinedProps = {
  shared: ReturnType<typeof joinedCharts>;
  current: LibraryCard;
  library?: string;
  blocked: boolean;
  blank: boolean;
  editorDirty: boolean;
  logoWrites: ReturnType<typeof useProviderLogoWrites>;
  quick: ReturnType<typeof useGalleryQuickEdit>;
  preventDraftReplacement: () => boolean;
  hasInput: () => boolean;
  reset: () => void;
  selectFirst: () => void;
};

export function GalleryJoinedToolbar({ shared, current, library, blocked, blank, editorDirty, logoWrites,
    quick, preventDraftReplacement, hasInput, reset, selectFirst }: JoinedProps) {
  const work = shared.read();
  const { pendingSaves } = logoWrites;
  const protectedCard = Boolean(current.protectedInterval || current.protectedBox);
  const { isEditing, displacedTitle, closeTitle } = quick;
  const pendingEdit = !!work?.edits?.files.length;
  const retryCopy = work?.copying ?? work?.copies?.files.find(item => item.source === current.id);
  const canRestoreTemplate = Boolean(retryCopy?.templateStyle && !work?.templateDraft);
  const busy = work?.status === "saving" || work?.status === "loading";
  const [manualRefresh, setManualRefresh] = useState<{ owner: NonNullable<typeof shared> }>();
  const refreshReading = work?.status === "loading" && manualRefresh?.owner === shared;
  const [intervalChoice, setIntervalChoice] = useState<{ id: string; version: number }>();
  const feedback = saveFeedback(!work || work.status === "template" ? "idle" : work.status, {
    draft: editorDirty || Boolean(work?.dirty), review: pendingEdit || Boolean(work?.review),
  });
  const options = work.rows.map(row =>
    <option key={row.id} value={row.id}>{row.title} · v{row.version} · {row.id.slice(-8)}</option>);
  return <div className={`${builderStyles.workTools} ${styles.joined}`}>
    <label>工作库图表
      <select id="joined-chart-select" className={builderStyles.toolSelect}
        disabled={blank || quick.active || busy || !!work.dirty || editorDirty || logoWrites.pending}
        value={work.base?.version ? work.base.id : ""}
        onChange={event => {
          if (preventDraftReplacement() || !event.target.value) return;
          reset();
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
          shared.refresh(event.target.value);
        }}>
        <option disabled value="">选择图表（{work.rows.length}）</option>
        {options}
      </select>
    </label>
    {library && <GalleryCombinationWorks key={library} library={library} blocked={blocked}
      canLeave={()=>!blocked&&!hasInput()&&!pendingSaves().length&&!shared.blocked()&&!shared.pending().length} />}
    <details>
      <summary id="joined-protected-interval-toggle">打开受保护区间</summary>
      <label>区间作品
        <select id="joined-protected-interval-select" className={builderStyles.toolSelect}
          disabled={blocked} value={intervalChoice?.id ?? ""}
          onChange={event => {
            const selected = work.rows.find(row => row.id === event.currentTarget.value);
            setIntervalChoice(selected ? { id: selected.id, version: selected.version } : undefined);
          }}>
          <option value="">选择工作库作品（{work.rows.length}）</option>
          {options}
        </select>
      </label>
      <button type="button" id="joined-open-protected-interval" className={builderStyles.iconBtn} disabled={blocked || !intervalChoice}
        onKeyDown={preventRepeatedBoardAction} onClick={event => {
          if (event.detail > 1 || !intervalChoice || shared.read() !== work || preventDraftReplacement()) return;
          reset();
          shared.refresh(intervalChoice.id, { version: intervalChoice.version });
          setIntervalChoice(undefined);
        }}>核对并打开所选区间</button>
    </details>
    <button type="button" className={builderStyles.iconBtn} id="joined-chart-refresh" disabled={blank || quick.active || (busy && !refreshReading) || editorDirty || logoWrites.pending}
      aria-disabled={refreshReading || undefined} aria-busy={refreshReading || undefined}
      onKeyDown={event => {
        if ((event.key === "Enter" || event.key === " ") &&
            (event.repeat || event.nativeEvent.isComposing || event.keyCode === 229 || shared.pending().length)) {
          event.preventDefault();
        }
      }}
      onClick={event => {
        const live = shared.read();
        if (hasInput() || event.detail > 1 || busy || editorDirty || logoWrites.pending ||
            pendingSaves().length || live !== work || shared.pending().length) return;
        if (live.dirty && !window.confirm("重新读取将丢弃当前未保存的输入，确认继续？")) return;
        if (isEditing() || shared.read() !== live || shared.pending().length || pendingSaves().length) return;
        reset();
        if (live.base?.version === 0) {
          shared.reset();
          selectFirst();
          shared.refresh();
        } else shared.refresh(live.base?.id, live.protectedInterval ? {} : undefined);
        const [completion] = shared.pending();
        if (!completion) return;
        // Keep focus on this button only during its own read.
        const request = { owner: shared };
        setManualRefresh(request);
        const clear = () => setManualRefresh(current => current === request ? undefined : current);
        void completion.then(clear, clear);
      }}>刷新</button>
    <button type="button" className={builderStyles.iconBtn} id="joined-chart-undo" disabled={blank || quick.active || busy || !work.undo || editorDirty || work.dirty || pendingEdit}
      onClick={() => { if (hasInput()) return; reset(); shared.undo(); }}>撤销上次修改</button>
    <button type="button" className={builderStyles.iconBtn} id="joined-chart-fork" disabled={blank || quick.active || protectedCard || busy || editorDirty || logoWrites.pending || canRestoreTemplate}
      onKeyDown={preventRepeatedBoardAction} onClick={event => {
        if (hasInput() || event.detail > 1 || shared.read() !== work || pendingSaves().length) return;
        reset(); shared.fork(current);
      }}>{work.templateDraft ? "核对并重试模板新图" : retryCopy ? "核对并重试副本" : "另存为副本"}</button>
    {displacedTitle && <div role="group" aria-label="标题草稿来源已切换">
      <span>旧标题未保存，未应用到当前作品。</span>
      <button id="library-discard-previous-title" type="button" onClick={()=>{ if (isEditing() && displacedTitle && shared.read()===work) closeTitle(); }}>放弃旧标题草稿</button>
    </div>}
    <span id="joined-chart-status" role="status" data-id={work.base?.id ?? work.copying?.id ?? ""} data-version={work.base?.version ?? 0} data-state={work.status} {...feedback.attributes}>
      {feedback.caption}
      {work.error ? " · " + work.error : work.status === "saved" ? (feedback.phase === "saved" ? " · v" : " · 库中 v") + work.base?.version :
        work.status === "template" && (feedback.caption ? " · " : "") + "内置模板 · 修改后自动保存为新作品"}
      {work.dirty && !busy ? work.templateDraft ? " 可下载图表 JSON，并核对后重试本次新建。" : work.copying ? " 副本尚未确认。此浏览器只保留核对记录，关闭前请下载图表 JSON。" : work.review ? " 请核对原图或下载未保存稿。" : " 此修改未确认入库，请在关闭前下载图表 JSON 或另存副本。" : ""}
    </span>
  </div>;
}
