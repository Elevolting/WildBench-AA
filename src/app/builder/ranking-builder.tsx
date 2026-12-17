"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight, Copy, Download, LayoutGrid, Palette, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { AaTaskSuiteCard } from "./aa-task-suite-card";
import { onBoardAction } from "./board-action";
import { RankingBoardOptions, RankingRemovalNotice } from "./_leaderboards/ranking-board-controls";
import { OpenRouterShareCard } from "./openrouter-share-card";
import { ModelAttributionMark } from "./model-attribution-mark";
import { MatrixArtworkContext } from "./matrix-artwork";
import { downloadJson } from "./download-json";
import { LeaderboardEditor } from "./leaderboard-editor";
import { useOverviewBoards } from "./_overview/use-overview-boards";
import type { StoredLeaderboard } from "./leaderboard-store";
import { type RankingDataset, formatSecondaryValue, formatScore } from "./model-ranking";
import { datedIntelligencePreset } from "./leaderboard-presets";
import { HISTORICAL_EXAMPLE_WORK } from "./ranking-snapshot-data";
import { PresetGallery } from "./preset-gallery";
import panel from "./ranking-overview.module.css";
import { RankingFileInput } from "./_leaderboards/ranking-file-input";
import { LeaderboardRecovery } from "./_leaderboards/leaderboard-recovery";
import { changeRankingQuery, useRankingQuery } from "./ranking-browser-state";
import { builtinSnapshot } from "./_leaderboards/ranking-snapshot";
import { publicationAttribution, publicationSource } from "./ranking-publication";
import { newBoardQuery, serviceLabel } from "./_leaderboards/ranking-filters-data";
import { useOverviewPublication } from "./_overview/use-overview-publication";
import { RankingOverviewSettings } from "./_overview/ranking-overview-settings";
import { RankingOverviewCard } from "./_overview/ranking-overview-card";
import { ProviderLibraryModal } from "./provider-library-modal";
import { WorkspaceHeader, WorkspaceMain } from "./workspace-header";
import styles from "./builder.module.css";
import motion from "./motion.module.css";

export function RankingBuilder({ example }: { example: RankingDataset }) {
  const query = useRankingQuery();
  const id = query.get("snapshot");
  const dataset = id !== null ? builtinSnapshot(id) : undefined;
  const snapshot = useMemo(() => id && dataset ? { id, dataset, updatedAt: "", customColors: {} } : undefined, [id, dataset]);
  if (id !== null && !dataset) return (
    <WorkspaceMain className={styles.workspace}>
      <WorkspaceHeader current="builder" actions={null} />
      <div id="builder-snapshot-unavailable" className={styles.notice} role="alert">
        <span>此分享链接中的榜单不可用。请核对链接，或返回本机榜单继续编辑。</span>
        <button id="builder-return-local" type="button" className={styles.chipBtn}
          onClick={() => changeRankingQuery({ ...newBoardQuery, tab: "", source: "" })}>返回本机榜单</button>
      </div>
    </WorkspaceMain>
  );
  return <RankingOverview example={example} query={query} snapshot={snapshot} />;
}

function RankingOverview({ example, query, snapshot }: {
  example: RankingDataset;
  query: URLSearchParams;
  snapshot: StoredLeaderboard | undefined;
}) {
  const boards = useOverviewBoards(example);
  const {
    store, activeBoard: localBoard, changingBoard, pendingChange, switchRanking,
    duplicateRanking, deleteRanking, restoreExample, error, setError,
    editorBoard, openEditor, closeEditor, handleSaveEditor, presetOpen, setPresetOpen,
    handleApplyPreset, handleCreateBlank, importFile, saveEditorCopy,
  } = boards;
  const view = useOverviewPublication(localBoard, snapshot, query);
  const { activeBoard, shared, dataset, sorted, providers, best, cheapest, setActiveTab, sortDirection, modelColorsError, blank } = view;
  const { sourceUrl } = publicationAttribution(dataset, sorted);
  const source = publicationSource(dataset, sorted);
  const editingBlocked = Boolean(shared) || changingBoard;
  const [providerLibOpen, setProviderLibOpen] = useState(false);

  function downloadData() {
    const json = view.serializeFile(activeBoard);
    const slug = dataset.title.replace(/[^\w\u4e00-\u9fa5-]+/g, "-").slice(0, 32) || "leaderboard";
    downloadJson(json, `${slug}.json`);
  }

  return (
    <WorkspaceMain className={styles.workspace}>
      <WorkspaceHeader
        current="builder"
        pendingWritesAction={pendingChange}
        actions={
          <>
            <button id="builder-new-board" type="button" disabled={changingBoard} onClick={() => setPresetOpen(true)}>
              <LayoutGrid size={15} /> 预设模板 / 新建
            </button>
            {!shared && (store.directory ?? store.boards).some(board => board.id === HISTORICAL_EXAMPLE_WORK) &&
              <button id="builder-open-dated-copy" type="button" disabled={changingBoard}
                onClick={() => void handleApplyPreset(datedIntelligencePreset)}>打开新版副本</button>}
            <button id="builder-provider-lib" type="button" onClick={() => setProviderLibOpen(true)}>
              <Palette size={15} /> 厂商库
            </button>
            <button id="builder-edit-board" type="button" disabled={editingBlocked} className={styles.darkBtn} onClick={openEditor}>
              <Pencil size={14} /> 编辑榜单数据
            </button>
            <button id="builder-export" type="button" disabled={changingBoard} title="下载全部模型和编辑设置" onClick={onBoardAction(downloadData)}>
              <Download size={15} /> 导出 JSON
            </button>
            <RankingFileInput buttonId="builder-import" inputId="builder-file" boardId={activeBoard.id}
              className={styles.primary} disabled={changingBoard} saveError={error} onImport={importFile} onError={setError} />
          </>
        }
      />

      <div className={styles.headingBand}>
        <div className={styles.heading}>
          <div>
            <div className={styles.boardSwitcherRow}>
              <span className={styles.boardPill}>自定义榜单工作台</span>
              <select
                id="builder-board-select"
                aria-label="切换当前榜单"
                className={styles.boardSelect}
                value={shared ? "shared-snapshot" : activeBoard.id}
                disabled={changingBoard}
                aria-busy={changingBoard}
                onChange={event => { void switchRanking(event.target.value); }}
              >
                {shared && <option value="shared-snapshot">{shared.title}</option>}
                {store.directory ? store.directory.map(item =>
                  <option key={item.id} value={item.id}>{item.title}（{item.count} 项） · {item.id.slice(-6)}</option>)
                  : <RankingBoardOptions boards={store.boards} />}
              </select>
              <button type="button" id="builder-duplicate-board" disabled={editingBlocked} className={styles.chipBtn} onClick={onBoardAction(duplicateRanking)} title="复制当前榜单为新副本">
                <Copy size={13} /> 复制一份
              </button>
              {store.directory ? (
                <button type="button" id="builder-work-refresh" disabled={editingBlocked} className={styles.chipBtn}
                  onClick={onBoardAction(boards.refresh)}><RotateCcw size={13} /> 刷新工作库</button>
              ) : store.boards.length > 1 ? (
                <button type="button" id="builder-delete-board" className={`${styles.chipBtn} ${styles.dangerBtn}`} disabled={editingBlocked} onClick={onBoardAction(deleteRanking)} title="删除当前榜单">
                  <Trash2 size={13} /> 删除
                </button>
              ) : (
                <button type="button" id="builder-reset" disabled={changingBoard} className={styles.chipBtn} onClick={onBoardAction(restoreExample)} title="新建示例榜并保留当前作品">
                  <RotateCcw size={13} /> 恢复示例
                </button>
              )}
            </div>

            <div key={activeBoard.id} className={`${styles.sectionTitleRow} ${motion.panelSwitch}`}>
              <span className={styles.sectionSquare} aria-hidden="true" />
              <h1 id="builder-title">{dataset.title}</h1>
            </div>
            <p>
              {sourceUrl === "#" ? (
                source
              ) : (
                <a href={sourceUrl} target="_blank" rel="noreferrer">
                  {source} ↗
                </a>
              )}
              <span> · 共 </span>
              <strong>{sorted.length}</strong> 个模型配置 · <strong>{providers.length}</strong> 家厂商
            </p>
          </div>

          <MatrixArtworkContext.Provider value={activeBoard.artwork}>
          <div className={panel.highlights} aria-label="榜单摘要">
            {best && (
              <a href="#builder-main-card" onClick={() => setActiveTab("index")}>
                <span>{sortDirection === "asc" ? "最低" : "最高"} {dataset.metric}</span>
                <ArrowUpRight size={16} aria-hidden="true" />
                <strong>{formatScore(best.score)}</strong>
                <span className={panel.identity} title={serviceLabel(best)}>
                  <ModelAttributionMark model={best} size={20} />
                  <span>{serviceLabel(best)}</span>
                </span>
              </a>
            )}
            {cheapest && (
              <a href="#builder-main-card" onClick={() => setActiveTab("cost")}>
                <span>最低{dataset.costLabel ?? "成本"}</span>
                <ArrowUpRight size={16} aria-hidden="true" />
                <strong>{formatSecondaryValue(cheapest.cost, dataset.costLabel)}</strong>
                <span className={panel.identity} title={serviceLabel(cheapest)}>
                  <ModelAttributionMark model={cheapest} size={20} />
                  <span>{serviceLabel(cheapest)}</span>
                </span>
              </a>
            )}
          </div>
          </MatrixArtworkContext.Provider>
        </div>
      </div>

      <div className={styles.content}>
        {store.readError && <p id="builder-storage-read-error" className={styles.error} role="alert">{store.readError}</p>}
        <RankingRemovalNotice commands={boards} blocked={editingBlocked} />
        <LeaderboardRecovery prefix="builder" example={example} recovery={store.recovery} />
        {modelColorsError && <p id="builder-model-colors-error" className={styles.error} role="alert">{modelColorsError}</p>}
        {error && (
          <p id="builder-import-error" className={styles.error} role="alert">
            {error}
          </p>
        )}

        <RankingOverviewSettings view={view} changingBoard={changingBoard} />
        <MatrixArtworkContext.Provider value={activeBoard.artwork}>
          <RankingOverviewCard view={view} boards={boards} />
        </MatrixArtworkContext.Provider>

        {!blank && <>
          <div style={{ marginTop: 28 }}>
            <AaTaskSuiteCard />
          </div>
          <div style={{ marginTop: 28 }}>
            <OpenRouterShareCard />
          </div>
        </>}
      </div>

      {providerLibOpen && (
        <ProviderLibraryModal onClose={() => setProviderLibOpen(false)} />
      )}

      {presetOpen && (
        <PresetGallery
          onSelectPreset={handleApplyPreset}
          onCreateBlank={handleCreateBlank}
          onClose={() => setPresetOpen(false)}
        />
      )}

      {editorBoard && (
        <LeaderboardEditor
          board={editorBoard}
          savedDataset={store.boards.find(item => item.id === editorBoard.id)?.dataset}
          onSaveCopy={saveEditorCopy}
          onSave={handleSaveEditor}
          onClose={closeEditor}
        />
      )}
    </WorkspaceMain>
  );
}
