import { onBoardAction, preventRepeatedBoardAction } from "../board-action";
import { downloadJson } from "../download-json";
import { presetScope } from "../figure-presets";
import builderStyles from "../builder.module.css";
import { serializeChartDocument } from "../../../shared/charts/chart-document";
import type { LibraryCard } from "./chart-library-session";
import type { CopyIntent } from "./chart-copy-intent";
import { styleValue } from "./figure-field";
import type { joinedCharts } from "./joined-charts";
import styles from "./library.module.css";
import type { ChartEdit } from "./theme-recovery";

type Session = Pick<ReturnType<typeof joinedCharts>, "read" | "preview" | "reviewTemplate" | "checkCopy" |
  "abandonCopy" | "retryEdit" | "reviewEdit" | "discardEdit">;
interface Options {
  shared?: Session;
  work?: ReturnType<Session["read"]>;
  cards: ReadonlyMap<string, LibraryCard>;
  blocked: boolean;
  titleOpen: boolean;
  activeEditor: () => boolean;
  pendingInput: () => boolean;
  beginCopyRead: () => void;
  closeEditor: () => void;
  setError: (message: string) => void;
}

const themeNames: Record<string, string> = { aa: "AA 经典白", dark: "极客暗黑", warm: "暖纸编辑", academic: "学术极简" };

function describeEdit({ field, original, target }: ChartEdit["entry"]) {
  if (field === "title") return `图表标题：${original} → ${target}`;
  if (field !== "figure") return `图卡皮肤：${themeNames[original]} → ${themeNames[target]}`;
  const appearance = styleValue(target);
  return "图表样式：" + (!appearance ? "恢复默认"
    : appearance.localOnly ? `仅覆盖 ${appearance.series?.length ?? 0} 个系列，保留原图皮肤`
    : appearance.frame && appearance.applied?.length === 0 && !appearance.series?.length && !appearance.rowColors?.length ? "画布外框 · " + appearance.frame.ratio
    : appearance.applied ? presetScope(appearance) + (appearance.series?.length ? ` · 另有 ${appearance.series.length} 个系列覆盖` : "")
    : `背景 ${appearance.background} · ${appearance.fontSize}px · ${appearance.palette.length} 色`);
}

/** Only the Gallery's existing browser-local recovery records. No new state,
 * record lookup or write. The session rechecks the exact record before acting. */
export function GalleryRecoveryRecords({ shared, work, cards, blocked, titleOpen, activeEditor,
  pendingInput, beginCopyRead, closeEditor, setError }: Options) {
  const moved = () => shared?.read() !== work || pendingInput();
  const staleButton = (button: HTMLButtonElement) => activeEditor() || !button.isConnected || button.disabled || moved();
  function openCopy(file: CopyIntent, detail: number, mode: "template" | "copy") {
    if (!shared || activeEditor() || detail > 1 || moved()) return;
    beginCopyRead();
    if (mode === "template") shared.reviewTemplate(file, cards.get(file.source));
    else shared.checkCopy(file);
  }
  return <>
    {work?.copies?.issue && <p role="alert" className={builderStyles.error}>{work.copies.issue}</p>}
    {shared && work?.copies?.files.map((file, index) =>
      <div className={styles.joined} key={file.operationId}>
        <span>{file.templateStyle ? "模板样式待核对" : "副本待核对"} · 原图 {file.source}（{file.version ? "v" + file.version : "新图"}） · 副本 {file.id}</span>
        {file.templateStyle && !work.templateDraft && <button type="button" id={`joined-chart-template-preview-${index}`}
          disabled={blocked || titleOpen || work.dirty || !cards.has(file.source)}
          onKeyDown={preventRepeatedBoardAction} onClick={event => openCopy(file, event.detail, "template")}>恢复模板样式到预览</button>}
        <button type="button" id={`joined-chart-copy-check-${index}`} data-copy-id={file.id} data-source-id={file.source}
          disabled={blocked || titleOpen || (work.dirty && work.copying?.operationId !== file.operationId)}
          onKeyDown={preventRepeatedBoardAction} onClick={event => openCopy(file, event.detail, "copy")}>只核对并打开副本</button>
        <button type="button" id={`joined-chart-copy-dismiss-${index}`} data-copy-id={file.id}
          disabled={blocked || titleOpen || (!!work.copying && work.copying.operationId !== file.operationId)}
          onKeyDown={preventRepeatedBoardAction} onClick={event => {
            const button = event.currentTarget;
            if (event.detail > 1 || staleButton(button)) return;
            const target = `原图 ${file.source} · v${file.version}\n副本 ${file.id}\n操作 ${file.operationId}`;
            const warning = file.templateStyle ? "将放弃这份模板样式待稿，不会删除已保存的图表。"
              : "不会删除库中副本或当前稿。再次另存可能产生重复副本。";
            if (!window.confirm(`仅放弃这条本机核对记录？\n${target}\n${warning}`)) return;
            if (!staleButton(button)) shared.abandonCopy(file);
          }}>放弃本条核对记录</button>
      </div>)}
    {work?.edits?.issue && <p role="alert" className={builderStyles.error}>{work.edits.issue}</p>}
    {shared && work?.edits?.files.map((file, index) => {
      const { target, operation, field } = file.entry;
      const disabled = blocked || !!work.copying || (!!work.review && work.review !== file);
      const detail = describeEdit(file.entry);
      const filename = "chart-" + (field ?? "theme") + "-unsaved.json";
      return <div className={styles.joined} key={operation.operationId} id={`joined-chart-pending-${index}`}
        data-work-id={operation.id} data-operation-id={operation.operationId} data-version={operation.baseVersion} data-field={file.entry.field ?? "theme"}>
        <span>待核对 · v{operation.baseVersion} · {detail}。{!file.issue && field &&
          "仅此浏览器及地址暂存，核对成功或手动清除后移除。"}{file.issue}</span>
        <button type="button" id={`joined-chart-export-unsaved-${index}`} disabled={disabled} onClick={() => {
          try { downloadJson(serializeChartDocument(shared.preview(file)), filename); }
          catch (issue) { setError(issue instanceof Error ? issue.message : String(issue)); }
        }}>下载未保存稿</button>
        {work.review === file ?
          <button type="button" id={`joined-chart-retry-unsaved-${index}`} disabled={disabled || titleOpen}
            onClick={onBoardAction(() => { if (activeEditor()) return; closeEditor(); shared.retryEdit(file); })}>核对并重试原图</button> :
          <button type="button" id={`joined-chart-open-unsaved-${index}`} disabled={disabled || titleOpen}
            onClick={onBoardAction(() => { if (activeEditor()) return; closeEditor(); setError(""); shared.reviewEdit(file); })}>恢复到预览</button>}
        <button type="button" id={`joined-chart-discard-unsaved-${index}`} disabled={disabled || titleOpen}
          onKeyDown={event => {
            if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
          }}
          onClick={event => {
            // The next row can move under the pointer before the second click.
            const button = event.currentTarget;
            if (event.detail > 1 || disabled || staleButton(button)) return;
            const action = file.raw ? "清除本条本机暂存" : "放弃本条未能暂存的页面修改";
            const change = field === "title" ? `图表标题：${JSON.stringify(target)}` : detail;
            const label = `图表 ${operation.id} · 基准 v${operation.baseVersion} · 操作 ${operation.operationId.slice(0, 8)}`;
            if (!window.confirm(`${action}？\n${label}\n${change}\n清除后无法恢复，不影响工作库和其他暂存。建议先下载未保存稿。`)) return;
            if (!staleButton(button) && shared.discardEdit(file)) closeEditor();
          }}>{file.raw ? "清除本条暂存" : "放弃本条未暂存修改"}</button>
      </div>;
    })}
  </>;
}
