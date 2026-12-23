import { hasParticipantBinding } from "../../../shared/score-measurement";
import { ChoiceSelect } from "../choice-select";
import { useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { onBoardAction } from "../board-action";
import { downloadJson } from "../download-json";
import { changeRankingQuery } from "../ranking-browser-state";
import { RankingFilters } from "../ranking-filters";
import { publicationView, rankingPublicationFile, publicCombinationRankingFile } from "./ranking-publication-file";
import { publicationOrderLabel } from "../ranking-publication";
import { rankingShareLink } from "../_leaderboards/ranking-snapshot";
import type { OverviewPublication } from "./use-overview-publication";
import panel from "../ranking-overview.module.css";
import styles from "../builder.module.css";
import motion from "../motion.module.css";

export function RankingOverviewSettings({ view, changingBoard }: { view: OverviewPublication; changingBoard: boolean }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shareStatus, setShareStatus] = useState<{ selection: string; message: string } | null>(null);
  const {
    activeBoard, dataset, coloredRows, query, sorted, previewRows, scope, topChoices,
    chartSelection, selectionError, matchedCount, featuredCount, showSource, shareable, comparison,
  } = view;
  const shareMismatch = Boolean(view.shared && comparison.hasPicks && !comparison.canCompare);
  const selection = JSON.stringify([activeBoard.id, query.toString()]);
  const exportLabel = publicationView(view) === view.activeTab ? "下载发布 JSON"
    : view.activeTab === "compare" ? "下载名单 JSON（PK 未选齐）" : "下载名单 JSON（无可绘制点）";

  async function copyShareLink() {
    if (!shareable || shareMismatch) return;
    try {
      const picks = comparison.hasPicks || view.activeTab !== "compare" ? comparison :
        { left: sorted[comparison.leftIndex]?.selectionKey ?? "", right: sorted[comparison.rightIndex]?.selectionKey ?? "" };
      const url = rankingShareLink(window.location.href, shareable, picks, coloredRows.map(row => row.selectionKey), coloredRows);
      await navigator.clipboard.writeText(url);
      setShareStatus({ selection, message: "已复制分享链接。链接使用接收端的图标和配色。" });
    } catch (issue) {
      setShareStatus({ selection, message: `无法复制分享链接。${issue instanceof Error ? issue.message : String(issue)}` });
    }
  }

  function downloadPublicCombination() {
    try {
      downloadJson(JSON.stringify(publicCombinationRankingFile(view), null, 2), "combination-public-readonly.json");
      setShareStatus({selection, message:"已下载只读公开字段；不附带私有端点、配置字段或原测引用，未在线发布。公开前请核对作者填写的名称、标题等显示文字。"});
    } catch (issue) {
      setShareStatus({selection, message: `无法生成只读公开字段。${issue instanceof Error ? issue.message : String(issue)}`});
    }
  }

  function downloadPublication() {
    try {
      downloadJson(view.serializeFile(rankingPublicationFile(view)), "leaderboard-publication.json");
      setShareStatus(null);
    } catch (issue) {
      setShareStatus({ selection, message: `无法生成发布文件。${issue instanceof Error ? issue.message : String(issue)}` });
    }
  }

  return <>
    {shareMismatch && <p role="status" id="share-mismatch">
      分享的对比项不完整、已被筛选或身份与当前快照不符。未自动替换模型。请调整筛选或重选后再分享，也可下载当前名单。
      <button type="button" className={styles.chipBtn} onClick={comparison.clear}>清除原对比，恢复默认</button>
    </p>}
    <button type="button" id="builder-toggle-settings" className={panel.toggle}
      aria-controls="builder-publication-settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(open => !open)}>
      <SlidersHorizontal size={16} aria-hidden="true" /> 发布与筛选
      <span>{sorted.length} / {dataset.models.length} 项</span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    <section id="builder-publication-settings" data-expanded={settingsOpen} data-export-exclude="true" aria-label="发布与筛选" className={`${panel.settings} ${motion.expandedPanel}`}>
      <div className={panel.publish}>
        <ChoiceSelect id="builder-publication-scope" aria-label="发布范围" value={scope}
          onChange={next => changeRankingQuery({ scope: next === "all" ? "all" : "" })}
          options={[{ value: "visible", label: "发布可见名单" }, { value: "all", label: "看全榜（含隐藏项）" }]} />
        <ChoiceSelect id="builder-score-selection" aria-label="发布名单数量" value={chartSelection}
          onChange={next => changeRankingQuery({ top: next === "all" ? "" : next })}
          options={[
            ...(chartSelection === "invalid" ? [{ disabled: true, value: "invalid", label: "数量无效" }] : []),
            { value: "all", label: `全部（${matchedCount} 项）` },
            ...(featuredCount > 0 || chartSelection === "featured" ? [{ value: "featured", label: `精选配置（${featuredCount}）` }] : []),
            ...topChoices.map(n => ({ value: String(n), label: `Top ${n} · ${publicationOrderLabel(dataset)}` })),
          ]} />
        <label><input id="builder-show-source" type="checkbox" checked={showSource}
          onChange={event => changeRankingQuery({ source: event.currentTarget.checked ? "" : "hide" })} /> PNG 带来源</label>
        <button id="builder-export-publication" title={`仅下载当前发布名单的 ${sorted.length} 项，保留当前顺序`} className={styles.chipBtn} type="button" disabled={changingBoard || !sorted.length}
          onClick={onBoardAction(downloadPublication)}>{exportLabel}</button>
        {sorted.some(hasParticipantBinding) && <button id="builder-export-public-combination" className={styles.chipBtn} type="button"
          disabled={changingBoard || !sorted.length} title="只读名单及公开字段；不含私有配置和原测谱系，不在线发布"
          onClick={onBoardAction(downloadPublicCombination)}>下载组合公开 JSON（只读）</button>}
        {!shareable && dataset.models.some(hasParticipantBinding) && <span id="builder-participant-share-note">
          内置分享链接不能保留参评配置或其历史绑定。要保留成员、角色和档位，请导出完整可编辑的榜单 JSON；这些配置不会写进分享地址。完整可编辑 JSON 是本地备份，可能含私有端点和配置，不应直接公开分享。
        </span>}
        {shareable && <button id="builder-share" className={styles.chipBtn} type="button" title="链接使用接收端的图标和配色。如需保留本机素材，请下载 JSON。"
          disabled={changingBoard || !!selectionError || shareMismatch}
          onClick={onBoardAction(copyShareLink)}>复制分享链接</button>}
        {shareStatus?.selection === selection && <span role="status">{shareStatus.message}</span>}
      </div>
      <p>按{publicationOrderLabel(dataset)}取前 N 项。PK 仅绘两项，预算覆盖只统计有对应报价的模型。完整作品另存全部编辑行。</p>
      <RankingFilters query={query} models={previewRows} />
    </section>
  </>;
}
