import type { RankingImport } from "../studio/ranking-import";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { publicationQuery } from "./ranking-publication-file";
import type { RankingDataset, RankingFile, RankingProject } from "../../../shared/ranking";
import type { LeaderboardPreset } from "../../../shared/catalog/leaderboard-presets";
import { createBlankDataset, type StoredLeaderboard } from "../leaderboard-store";
import { updateLeaderboardStore } from "../leaderboard-storage";
import { useJoinedLibrary } from "../work-session";
import { changeRankingQuery } from "../ranking-browser-state";
import { applyRankingEdit } from "../ranking-edit";
import { newBoardQuery } from "../../../shared/ranking-query";
import { draftCopy, selectedBoard, useBoardCommands, useRankingBoards, type StoreUpdate } from "../_leaderboards/use-ranking-boards";

export function useOverviewBoards(example: RankingDataset) {
  const library = useJoinedLibrary();
  const update = library?.update ?? updateLeaderboardStore;
  const { store, activeBoard } = useRankingBoards(example, library);
  const [error, setError] = useState("");
  const [provider, setProvider] = useState<string | null>(null);
  const [editorBoard, setEditorBoard] = useState<StoredLeaderboard | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const [presetOpen, setPresetOpen] = useState(false);
  const commands = useBoardCommands(example, store, updateBoardList);

  async function updateBoardList(command: StoreUpdate) {
    try {
      const next = await update(example, command);
      setProvider(null);
      changeRankingQuery(newBoardQuery);
      setError("");
      return next;
    } catch (issue) {
      setError(`榜单切换失败。${issue instanceof Error ? issue.message : String(issue)}`);
      return null;
    }
  }

  function openEditor(event: MouseEvent<HTMLButtonElement>) {
    opener.current = event.currentTarget;
    setEditorBoard(activeBoard);
  }

  useEffect(() => {
    if (editorBoard || !opener.current) return;
    const trigger = opener.current;
    opener.current = null;
    if (document.activeElement !== document.body) return;
    const target = trigger.isConnected ? trigger : document.getElementById("builder-edit-chart");
    target?.focus({ preventScroll: true });
  }, [editorBoard]);

  async function handleCreateBlank() {
    const dataset = createBlankDataset(`自定义榜单 ${(store.directory ?? store.boards).length + 1}`, "综合指数");
    setPresetOpen(false);
    const next = await commands.createRanking({ dataset, customColors: {} }, undefined, "blank");
    if (!next) return;
    opener.current = document.querySelector<HTMLButtonElement>("#builder-new-board");
    setEditorBoard(selectedBoard(next));
  }

  async function handleApplyPreset(preset: LeaderboardPreset) {
    setPresetOpen(false);
    if (await commands.createRanking({ dataset: preset.dataset, customColors: preset.customColors })) {
      changeRankingQuery({ tab: "" });
    }
  }

  async function handleSaveEditor({ dataset, customColors }: RankingProject) {
    if (!editorBoard) throw new Error("编辑器未关联榜单。");
    await update(example, latest => applyRankingEdit(latest, {
      boardId: editorBoard.id,
      base: editorBoard.dataset,
      dataset,
      colors: { base: editorBoard.customColors, draft: customColors },
    }, new Date().toISOString()).state);
    setProvider(null);
    setError("");
  }

  async function saveEditorCopy(project: RankingProject) {
    if (!editorBoard) throw new Error("编辑器未关联榜单。");
    await update(example, draftCopy(editorBoard.id, project));
    setProvider(null);
    changeRankingQuery(newBoardQuery);
    setError("");
  }

  async function importFile(project: RankingFile | undefined, candidate?: RankingImport) {
    const saved = await commands.createRanking(project, candidate, "archive");
    if (saved && project?.publishedView) changeRankingQuery(publicationQuery(project, saved.activeId));
    return saved !== null;
  }

  async function refresh() {
    if (!library) return;
    try {
      await library.refresh();
      setError("");
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
  }

  return {
    ...commands, refresh, store, activeBoard, provider, setProvider, error, setError,
    editorBoard, openEditor, closeEditor: () => setEditorBoard(null), handleSaveEditor, presetOpen, setPresetOpen,
    handleApplyPreset, handleCreateBlank, importFile, saveEditorCopy,
  };
}

export type OverviewBoards = ReturnType<typeof useOverviewBoards>;
