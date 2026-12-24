import { useLayoutEffect, useRef, useState } from "react";
import { ClipboardPaste } from "lucide-react";
import type { RankingDataset } from "../../shared/ranking";
import { replacementTitle, type ImportMode, type PasteNumberFormat, type RankingImportRequest } from "../../shared/ranking-import";
import { rankingPresets } from "./_leaderboards/ranking-snapshot";
import { requestRankingImport } from "./local-api";
import { mergeLeaderboardDataset, sameRankingValue } from "./ranking-merge";
import { PasteNumberFormatField } from "./paste-number-format";
import { PasteScoreMappingField, usePasteError, usePasteScoreMapping } from "./paste-score-mapping";
import { useUnsavedWarning } from "./use-unsaved-warning";
import styles from "./builder.module.css";
import fieldStyles from "./editor-fields.module.css";
import motion from "./motion.module.css";

interface PasteDraft {
  text: string;
  format: PasteNumberFormat;
  open: boolean;
  interruption?: string;
}

const emptyDraft: PasteDraft = { text: "", format: "decimal-point", open: false };

export function useRankingPasteDraft(boardId: string) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, PasteDraft>>(() => new Map());
  const [inFlight, setInFlight] = useState<ReadonlyMap<string, AbortSignal>>(() => new Map());
  const draft = drafts.get(boardId) ?? emptyDraft;
  const dirty = [...drafts.values()].some(entry => entry.text.trim().length > 0);
  useUnsavedWarning(dirty);

  function change(patch: Partial<PasteDraft>) {
    setDrafts(previous => new Map(previous).set(boardId, { ...(previous.get(boardId) ?? emptyDraft), ...patch }));
  }

  function discard(id: string) {
    setDrafts(previous => {
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  }

  function finish() {
    setDrafts(previous => {
      const current = previous.get(boardId);
      if (!current || current.text !== draft.text || current.format !== draft.format) return previous;
      return new Map(previous).set(boardId, { ...current, text: "", open: false });
    });
  }

  function endRequest(signal: AbortSignal, interruption: string | undefined) {
    if (interruption) {
      setDrafts(previous => {
        const current = previous.get(boardId);
        if (!current?.text.trim()) return previous;
        return new Map(previous).set(boardId, { ...current, interruption });
      });
    }
    setInFlight(current => {
      if (current.get(boardId) !== signal) return current;
      const next = new Map(current);
      next.delete(boardId);
      return next;
    });
  }

  return {
    boardId, draft, drafts, dirty, change, discard, finish, pending: inFlight.has(boardId),
    beginRequest: (signal: AbortSignal) => {
      if (draft.interruption) change({ interruption: undefined });
      setInFlight(current => new Map(current).set(boardId, signal));
    },
    endRequest,
  };
}

const labels = {
  studio: {
    title: "批量粘贴", toggleId: "studio-ranking-toggle-paste", collapse: "收起", expand: "展开粘贴",
    placeholder: "直接粘贴表格（列顺序：名称, 厂商, 分数, 成本(可选), 公开API(可选)）",
    actionId: "studio-ranking-paste", replace: "覆盖列表", append: "追加到末尾",
  },
  editor: {
    title: "批量粘贴表格（Excel / 飞书 / CSV / Markdown）", toggleId: "editor-toggle-paste", collapse: "收起粘贴区", expand: "展开批量粘贴",
    placeholder: "直接粘贴 Excel/CSV/Markdown 表格，列顺序：模型名, 厂商, 分数, 成本(可选), 公开API(可选)\n例如：\nClaude Fable 5.2 (max)\tAnthropic\t65\t26.54\ttrue\nGPT-6.2 Astra (max)\tOpenAI\t62\t4.00\ttrue",
    actionId: "editor-paste", replace: "覆盖当前模型列表", append: "追加到列表末尾",
  },
};

interface RankingPasteProps {
  prefix: keyof typeof labels;
  session: ReturnType<typeof useRankingPasteDraft>;
  dataset: RankingDataset;
  savedDataset: RankingDataset | undefined;
  draftSources: readonly { subscribe: (listener: () => void) => () => void }[];
  draftCount: number;
  scoreSuffix: string;
  onStart: () => void;
  onReady: (dataset: RankingDataset, mode: ImportMode, report: string) => boolean | Promise<boolean>;
}

/** Check only changes made while parsing. The actual save still merges against the latest locked board. */
function importConflict(
  saved: RankingDataset | undefined, latest: RankingDataset | undefined, target: RankingDataset, imported: RankingDataset,
): string | undefined {
  if (sameRankingValue(saved, latest) || sameRankingValue(target, latest)) return;
  if (!saved || !latest) return "解析期间原榜单已变更或删除。";
  const axes = ["metric", "costLabel", "sortDirection"] as const;
  if (axes.some(key => saved[key] !== latest[key] && target[key] !== latest[key])) {
    return "解析期间榜单的指标、单位或优选方向已变更。";
  }
  try {
    // The overview target may already exclude rows removed locally. Compare both edits to the saved order.
    mergeLeaderboardDataset(saved, imported, latest);
  } catch (issue) {
    if (!(issue instanceof Error) || issue.name !== "Error") throw issue;
    return "本次导入会覆盖另一标签页刚保存的修改。";
  }
}

export function RankingPaste({
  prefix, session, dataset, savedDataset, draftSources, draftCount, scoreSuffix, onStart, onReady,
}: RankingPasteProps) {
  const copy = labels[prefix];
  const { boardId, draft, change, finish, pending } = session;
  const { text, format, open, interruption } = draft;
  const error = usePasteError(prefix);
  const score = usePasteScoreMapping({ boardId, text, format, metric: dataset.metric });
  const request = useRef<{ controller: AbortController; dataset: RankingDataset } | null>(null);
  const latestSaved = useRef(savedDataset);

  // Only a pending parse can be cancelled. Once accepted, the save belongs to its original board.
  useLayoutEffect(() => () => request.current?.controller.abort(), [boardId, text, format, draftCount, score.mapping]);
  useLayoutEffect(() => {
    latestSaved.current = savedDataset;
    const active = request.current;
    if (!active || active.dataset === dataset) return;
    // Overview drafts include unparsed rows. Studio may receive a saved snapshot from another tab or a blur.
    if (prefix === "editor" || dataset !== savedDataset) active.controller.abort();
  }, [dataset, prefix, savedDataset]);
  useLayoutEffect(() => {
    if (!pending) return;
    const unsubscribe = draftSources.map(source => source.subscribe(() => request.current?.controller.abort()));
    return () => { for (const stop of unsubscribe) stop(); };
  }, [pending, draftSources]);

  function edit(patch: Partial<PasteDraft>) {
    change({ ...patch, interruption: undefined });
    score.reset();
    error.clear();
  }

  async function submit(mode: ImportMode) {
    if (request.current || pending) return;
    onStart();
    error.begin();
    const controller = new AbortController();
    let conflict: string | undefined;
    request.current = { controller, dataset };
    session.beginRequest(controller.signal);
    try {
      const input: RankingImportRequest = {
        rawText: text, format, mode, draftCount,
        dataset: mode === "append" ? dataset : { ...dataset, title: replacementTitle(dataset, rankingPresets), models: [] },
        selectedScore: score.mapping?.selected ?? null,
        direction: score.mapping?.direction ?? null,
      };
      const result = await requestRankingImport(input, controller.signal);
      if (controller.signal.aborted) return;
      request.current = null;
      if (result.kind === "choose-column") {
        score.ask(result.columns, result.costLabel);
        error.show("表头缺少必填列「分数」，请选择源分数列。", "score-column");
      } else if (result.kind === "choose-direction") {
        if (result.column) score.askDirection(result.column, result.costLabel);
        error.show("请选择新指标的优选方向，再覆盖导入。", "score-column-direction");
      } else {
        conflict = importConflict(savedDataset, latestSaved.current, dataset, result.dataset);
        if (!conflict && await onReady(result.dataset, mode, result.report)) {
          finish();
          score.reset();
        }
      }
    } catch (issue) {
      if (!controller.signal.aborted) error.show(issue instanceof Error ? issue.message : String(issue), "input");
    } finally {
      if (request.current?.controller === controller) request.current = null;
      session.endRequest(controller.signal, controller.signal.aborted ? "编辑状态已改变。" : conflict);
    }
  }

  return <section className={fieldStyles.editorSection}>
    <h3>
      <span>{copy.title}</span>
      <button type="button" id={copy.toggleId} className={styles.chipBtn} aria-expanded={open} onClick={() => change({ open: !open })}>
        <ClipboardPaste size={14} /> {open ? copy.collapse : copy.expand}
      </button>
    </h3>
    {pending && <p id={`${prefix}-paste-pending`} role="status">正在导入表格…</p>}
    {interruption && <p id={`${prefix}-paste-interrupted`} className={styles.notice} role="status">
      {interruption}本次导入已取消。粘贴内容已保留，请核对后重新导入。
    </p>}
    {error.message && <p id={error.id} className={styles.error} role="alert">{error.message}</p>}
    {open && <div className={`${motion.stackedContent} ${motion.detailReveal}`} aria-busy={pending}>
      <textarea id={`${prefix}-paste-input`} className={fieldStyles.pasteBox} value={text} aria-label="粘贴表格"
        aria-invalid={error.errorFor("input") ? true : undefined} aria-describedby={error.errorFor("input")}
        onChange={event => edit({ text: event.target.value })} placeholder={copy.placeholder} />
      <PasteNumberFormatField id={`${prefix}-paste-number-format`} value={format} onChange={format => edit({ format })} />
      {score.mapping && <PasteScoreMappingField id={`${prefix}-paste-score-column`} mapping={score.mapping}
        currentDirection={dataset.sortDirection ?? "desc"} currentCostLabel={dataset.costLabel || "每任务成本（USD）"} scoreSuffix={scoreSuffix}
        columnError={error.errorFor("score-column")} directionError={error.errorFor("score-column-direction")}
        onChange={column => { score.choose(column); error.clear(); }}
        onDirection={direction => { score.chooseDirection(direction); error.clear(); }} />}
      <div className={fieldStyles.toolRow}>
        <button type="button" className={styles.chipBtn} id={`${copy.actionId}-replace`} disabled={pending} onClick={() => submit("replace")}>{copy.replace}</button>
        <button type="button" className={styles.chipBtn} id={`${copy.actionId}-append`} disabled={pending} onClick={() => submit("append")}>{copy.append}</button>
        {text && <button id={`${prefix}-paste-clear`} type="button" className={styles.chipBtn}
          onClick={() => edit({ text: "" })}>清空粘贴内容</button>}
      </div>
    </div>}
  </section>;
}
