import { useLayoutEffect, useRef, useState } from "react";
import { ClipboardPaste } from "lucide-react";
import type { RankingDataset } from "../../shared/ranking";
import { readRankingImportResult, type ImportMode, type PasteNumberFormat, type RankingImportRequest } from "../../shared/ranking-import";
import { postLocal } from "./local-api";
import { PasteNumberFormatField } from "./paste-number-format";
import { PasteScoreMappingField, usePasteError, usePasteScoreMapping } from "./paste-score-mapping";
import styles from "./builder.module.css";
import motion from "./motion.module.css";

interface PasteDraft {
  text: string;
  format: PasteNumberFormat;
  open: boolean;
}

const emptyDraft: PasteDraft = { text: "", format: "decimal-point", open: false };

export function useRankingPasteDraft(boardId: string) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, PasteDraft>>(() => new Map());
  const [inFlight, setInFlight] = useState<{ boardId: string; signal: AbortSignal } | null>(null);
  const draft = drafts.get(boardId) ?? emptyDraft;

  function change(patch: Partial<PasteDraft>) {
    setDrafts(previous => new Map(previous).set(boardId, { ...(previous.get(boardId) ?? emptyDraft), ...patch }));
  }

  function finish() {
    setDrafts(previous => previous.get(boardId) === draft
      ? new Map(previous).set(boardId, { ...draft, text: "", open: false })
      : previous);
  }

  return {
    boardId, draft, change, finish, pending: inFlight?.boardId === boardId,
    beginRequest: (signal: AbortSignal) => setInFlight({ boardId, signal }),
    endRequest: (signal: AbortSignal) => setInFlight(current => current?.signal === signal ? null : current),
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
  draftCount: number;
  scoreSuffix: string;
  onStart: () => void;
  onReady: (dataset: RankingDataset, mode: ImportMode, report: string) => boolean | Promise<boolean>;
}

export function RankingPaste({ prefix, session, dataset, draftCount, scoreSuffix, onStart, onReady }: RankingPasteProps) {
  const copy = labels[prefix];
  const { boardId, draft, change, finish, pending } = session;
  const { text, format, open } = draft;
  const error = usePasteError(prefix);
  const score = usePasteScoreMapping({ boardId, text, format, metric: dataset.metric });
  const request = useRef<AbortController | null>(null);

  // A reply for an obsolete draft must never replace the current editor or another board.
  useLayoutEffect(() => () => request.current?.abort(), [boardId, draft, dataset, draftCount, score.mapping]);

  function edit(patch: Partial<PasteDraft>) {
    change(patch);
    score.reset();
    error.clear();
  }

  async function submit(mode: ImportMode) {
    if (request.current || pending) return;
    onStart();
    error.clear();
    const controller = new AbortController();
    request.current = controller;
    session.beginRequest(controller.signal);
    try {
      const input: RankingImportRequest = {
        rawText: text, format, mode, draftCount,
        dataset: mode === "append" ? dataset : { ...dataset, models: [] },
        selectedScore: score.mapping?.selected ?? null,
        direction: score.mapping?.direction ?? null,
      };
      const result = readRankingImportResult(await postLocal("/api/v1/rankings/import", input, controller.signal));
      if (controller.signal.aborted) return;
      if (result.kind === "choose-column") {
        score.ask(result.columns, result.costLabel);
        error.show("表头缺少必填列「分数」，请选择源分数列。", "score-column");
      } else if (result.kind === "choose-direction") {
        if (result.column) score.askDirection(result.column, result.costLabel);
        error.show("请选择新指标的优选方向，再覆盖导入。", "score-column-direction");
      } else if (await onReady(result.dataset, mode, result.report)) {
        finish();
        score.reset();
      }
    } catch (issue) {
      if (!controller.signal.aborted) error.show(issue instanceof Error ? issue.message : String(issue), "input");
    } finally {
      request.current = null;
      session.endRequest(controller.signal);
    }
  }

  return <section className={styles.editorSection}>
    <h3>
      <span>{copy.title}</span>
      <button type="button" id={copy.toggleId} className={styles.chipBtn} aria-expanded={open} onClick={() => change({ open: !open })}>
        <ClipboardPaste size={14} /> {open ? copy.collapse : copy.expand}
      </button>
    </h3>
    {open && <div className={`${motion.stackedContent} ${motion.detailReveal}`} aria-busy={pending}>
      <textarea id={`${prefix}-paste-input`} className={styles.pasteBox} value={text} aria-label="粘贴表格"
        aria-invalid={error.errorFor("input") ? true : undefined} aria-describedby={error.errorFor("input")}
        onChange={event => edit({ text: event.target.value })} placeholder={copy.placeholder} />
      <PasteNumberFormatField id={`${prefix}-paste-number-format`} value={format} onChange={format => edit({ format })} />
      {pending && <p role="status">正在导入表格…</p>}
      {error.message && <p id={error.id} className={styles.error} role="alert">{error.message}</p>}
      {score.mapping && <PasteScoreMappingField id={`${prefix}-paste-score-column`} mapping={score.mapping}
        currentDirection={dataset.sortDirection ?? "desc"} currentCostLabel={dataset.costLabel || "每任务成本（USD）"} scoreSuffix={scoreSuffix}
        columnError={error.errorFor("score-column")} directionError={error.errorFor("score-column-direction")}
        onChange={column => { score.choose(column); error.clear(); }}
        onDirection={direction => { score.chooseDirection(direction); error.clear(); }} />}
      <div className={styles.toolRow}>
        <button type="button" className={styles.chipBtn} id={`${copy.actionId}-replace`} disabled={pending} onClick={() => submit("replace")}>{copy.replace}</button>
        <button type="button" className={styles.chipBtn} id={`${copy.actionId}-append`} disabled={pending} onClick={() => submit("append")}>{copy.append}</button>
      </div>
    </div>}
  </section>;
}
