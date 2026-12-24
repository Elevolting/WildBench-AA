import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { useJoinedLibrary } from "./work-session";
import { joinedHeaders } from "./work-session-headers";
import { modelColorOverride, useModelColors } from "./model-colors";
import { collectMatrixArtwork } from "./matrix-artwork";
import { rankingPublishers } from "./_leaderboards/ranking-artwork";
import { changedCatalogField, type CatalogEditGuard } from "./_catalog/catalog-edit-guard";
import { confirmWorkspaceExit, useUnsavedWarning } from "./use-unsaved-warning";
import type { ModelPreset } from "../../shared/catalog/model-preset-entries";
import { appendPresetModel, parseRankingInput, presetTarget, type PresetTarget } from "./_leaderboards/ranking-input";
import styles from "./model-library.module.css";

const prefix = "studio-model-library-detail";

async function loadRankingActions() {
  const [store, storage, example] = await Promise.all([
    import("./leaderboard-store"), import("./leaderboard-storage"), import("../../shared/catalog/ranking-snapshot-data"),
  ]);
  return { ...store, ...storage, example: example.currentExample };
}

export function ModelLibraryRankingAdd({ model, removed, guard: { scoreRef, leaveScore } }: {
  model: ModelPreset;
  removed: boolean;
  guard: CatalogEditGuard;
}) {
  const library = useJoinedLibrary();
  const { colors } = useModelColors();
  const [target, setTarget] = useState<PresetTarget | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedWarning(pending || dirty);

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      await action();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  async function readTarget({ example, loadLeaderboardStore }: Awaited<ReturnType<typeof loadRankingActions>>) {
    // The score belongs to the form's original board, not to a later tab selection.
    const expected = target?.id ?? library?.snapshot().id;
    if (library && library.snapshot().id !== expected) {
      throw new Error("当前单榜已切换。请保留分数，取消后在工作台重新选择目标。");
    }
    const state = library
      ? await library.refresh(expected, "exact").catch(issue => {
        const reason = issue instanceof Error ? issue.message : String(issue);
        throw new Error(`未能核对目标单榜（${expected}）：${reason}请核对或恢复原榜后重新读取。`);
      })
      : loadLeaderboardStore(example, "");
    if (state.readError) throw new Error(state.readError);
    if (state.recovery) throw new Error(`榜单需要先恢复。请打开工作台处理恢复提示。${state.recovery.reason}`);
    if (expected && state.activeId !== expected) throw new Error("原目标单榜已移除或切换。请保留分数，取消后在工作台重新选择。");
    const board = state.boards.find(({ id }) => id === state.activeId);
    if (!board) throw new Error("没有可用的当前单榜。请在工作台选定一个榜单。");
    const next = presetTarget(board);
    if (target && (next.metric !== target.metric || next.title !== target.title)) {
      throw new Error("目标榜单名称或评分指标已变化。请保留分数，取消后重新确认榜单和指标再填写。");
    }
    return next;
  }

  function prepare() {
    return run(async () => {
      const next = await readTarget(await loadRankingActions());
      if (!target) setTarget(next);
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("score");
    if (removed || !target || !(input instanceof HTMLInputElement) || !input.reportValidity()) return;
    const parsed = parseRankingInput("score", input.value, undefined);
    if ("error" in parsed || parsed.value === null) {
      setError("error" in parsed ? parsed.error : "请填写有效分数。");
      input.focus();
      return;
    }
    const score = parsed.value;
    return run(async () => {
      const actions = await loadRankingActions();
      if (library) await readTarget(actions);
      const { example, updateLeaderboardStore, updateBoardDataset } = actions;
      const update = library?.update ?? updateLeaderboardStore;
      await update(example, state => {
        if (library && joinedHeaders()["X-WildBench-Library"] !== library.identity.id) {
          throw new Error("工作库已切换，请保留输入并核对原工作库。");
        }
        const dataset = appendPresetModel(state, target, model, score);
        const next = updateBoardDataset(state, target.id, dataset, new Date().toISOString());
        if (!library) return next;
        // The selected card may belong to a migrated source. Bind its provider
        // artwork to the work, even if another tab uses a different source.
        return { ...next, boards: next.boards.map(board => {
          if (board.id !== target.id) return board;
          const artwork = collectMatrixArtwork(board.dataset.models, board.artwork,
            row => modelColorOverride(row, colors), rankingPublishers);
          return artwork.entries.length ? { ...board, artwork } : board;
        }) };
      });
      setDirty(false);
      setSaved(true);
    });
  }

  if (saved && target) return <div className={styles.notice} role="status" id={`${prefix}-added`}>
    已加入「{target.title}」。 <Link href="/builder/studio" onNavigate={event => { if (!confirmWorkspaceExit(undefined)) event.preventDefault(); }} id={`${prefix}-open-board`} className={styles.sourceLink}>打开单榜工作台</Link>
  </div>;

  if (removed && !target && !error) return null;

  return <div>
    {error && <p id={`${prefix}-error`} className={styles.error} role="alert">{error}</p>}
    {target ? <form ref={scoreRef} onInput={event => setDirty(Boolean(changedCatalogField(event.currentTarget)))}
      onSubmit={submit} id={`${prefix}-add-form`} className={styles.customForm} aria-busy={pending}>
      <p data-work-id={target.id}>目标榜单「{target.title}」{library && " · " + library.identity.name}</p>
      <label htmlFor={`${prefix}-score`}>分数 · {target.metric}</label>
      <input id={`${prefix}-score`} name="score" aria-describedby={removed ? "studio-model-library-removed" : error ? `${prefix}-error` : undefined}
        type="number" step="any" min={-1e9} max={1e9} required autoFocus disabled={pending} readOnly={removed} />
      <div className={styles.controls}>
        <button type="button" id={`${prefix}-cancel-add`} className={styles.customToggle} disabled={pending}
          onClick={() => leaveScore(() => { setTarget(null); setDirty(false); setError(""); })}>取消</button>
        <button type="button" id={`${prefix}-reload-board`} className={styles.customToggle} disabled={pending || removed} onClick={prepare}>重新读取目标榜单</button>
        <button type="submit" id={`${prefix}-submit-add`} className={styles.customToggle} disabled={pending || removed}>确认加入</button>
      </div>
    </form> : <div className={styles.controls}>
      <button type="button" id={`${prefix}-start-add`} className={styles.customToggle} disabled={pending || removed} onClick={prepare}>
        <Plus size={15} aria-hidden="true" /> 加入当前单榜
      </button>
    </div>}
  </div>;
}
