"use client";

import { defaultTaskCostLabel } from "../../shared/ranking-measures";
import { Plus, RotateCcw, X } from "lucide-react";
import { onBoardAction } from "./board-action";
import { DiscardDialog, EditorDrawer } from "./editor-dialog";
import { type EditableRow, hasModelData } from "./_overview/editable-ranking-rows";
import { rankingFieldColor } from "./_leaderboards/ranking-artwork";
import { ModelCapsuleEditor } from "./model-capsule-editor";
import { useModelColors } from "./model-colors";
import { ModelLabelEditor } from "./model-label-editor";
import { OverviewModelTable } from "./_overview/overview-model-table";
import { LogoWriteFeedback } from "./use-provider-logo-writes";
import { ProviderSwatches } from "./provider-swatches";
import { ProviderCapsuleField } from "./provider-capsule-picker";
import { RankingPaste } from "./ranking-paste";
import { RowDraftWarning } from "./_leaderboards/row-draft-store";
import { type OverviewEditorProps, useOverviewEditor } from "./_overview/use-overview-editor";
import styles from "./builder.module.css";
import fieldStyles from "./editor-fields.module.css";
import motion from "./motion.module.css";

export function LeaderboardEditor(props: OverviewEditorProps) {
  const editor = useOverviewEditor(props);
  const { onClose } = props;
  const {
    rows, labels, customEfforts, updateRow, addRow, removeRow, selectedRow, setSelectedRowId, capsuleModels,
    colors, paste, pasteTarget, applyPaste, feedback, setFeedback, error, setError,
    batchMode, setBatchMode, confirmDiscard, setConfirmDiscard, dirty, canClose, requestClose,
    failedSave, saving, invalidName, exportDraft, handleSave, saveCopy,
  } = editor;
  const { title, setTitle, metric, setMetric, sortDirection, setSortDirection, costLabel, setCostLabel,
    source, setSource, sourceUrl, setSourceUrl } = editor.metadata;
  const { colors: modelColors } = useModelColors();

  const discardDialog = <>
    <RowDraftWarning store={labels.drafts} />
    {confirmDiscard && <DiscardDialog onContinue={() => setConfirmDiscard(false)} onDiscard={onClose} />}
  </>;

  const recoveryActions = failedSave && <>
    <button type="button" id="editor-copy-unsaved" disabled={saving || paste.pending || Boolean(invalidName)}
      onClick={saveCopy}>另存副本</button>
    <button type="button" id="editor-export-unsaved" disabled={saving || Boolean(invalidName)} onClick={exportDraft}>下载未保存稿</button>
  </>;

  if (!batchMode) {
    return (
      <ModelCapsuleEditor idPrefix="editor-model-capsule" title="编辑榜单数据" artwork={props.board.artwork}
        models={capsuleModels} selectedKey={selectedRow?.id ?? null} onSelect={setSelectedRowId}
        onClose={onClose} closeDisabled={saving} onBeforeClose={async () => canClose()}>
        {discardDialog}
        <div className={fieldStyles.toolRow}>
          <button type="button" id="editor-open-batch-table" className={styles.chipBtn} onClick={() => setBatchMode(true)} disabled={saving}>
            打开批量表格
          </button>
          <button type="button" id="editor-open-batch-paste" className={styles.chipBtn} onClick={() => { paste.change({ open: true }); setBatchMode(true); }} disabled={saving}>
            粘贴数据
          </button>
          <button type="button" id="editor-capsule-add-row" className={styles.chipBtn} onClick={onBoardAction(addRow)} disabled={saving}>
            <Plus size={14} /> 添加模型
          </button>
        </div>
        {invalidName && <p className={styles.error} role="alert">第 {invalidName.index + 1} 行模型名称尚未保存。{invalidName.error}</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {selectedRow && <div key={selectedRow.id} className={`${fieldStyles.metaGrid} ${motion.detailReveal}`}>
          <div className={fieldStyles.field}>
            <span>名称 / 思考档位</span>
            <ModelLabelEditor customEfforts={customEfforts} field={labels.field(selectedRow.id, selectedRow.name)} rowNumber={rows.indexOf(selectedRow) + 1}
              nameTestId="editor-capsule-name" effortTestId="editor-capsule-effort"
              onCommit={name => updateRow(selectedRow.id, { name })} />
          </div>
          <div className={fieldStyles.field}>
            <label htmlFor="editor-capsule-provider">厂商</label>
            <ProviderCapsuleField id="editor-capsule-provider" value={selectedRow.provider} maxLength={60}
              onChange={provider => updateRow(selectedRow.id, { provider })} />
          </div>
          <label className={fieldStyles.field}>分数
            <input type="text" inputMode="decimal" id="editor-capsule-score" value={selectedRow.score}
              onChange={event => updateRow(selectedRow.id, { score: event.currentTarget.value })} />
          </label>
          <label className={fieldStyles.field}>{costLabel.trim() || defaultTaskCostLabel}
            <input type="text" id="editor-capsule-cost" value={selectedRow.cost} placeholder="留空为无"
              onChange={event => updateRow(selectedRow.id, { cost: event.currentTarget.value })} />
          </label>
          <label className={fieldStyles.field}>API 端点
            <input id="editor-capsule-endpoint" value={selectedRow.endpoint ?? ""} maxLength={120}
              onChange={event => updateRow(selectedRow.id, { endpoint: event.currentTarget.value })} />
          </label>
          <label className={fieldStyles.field}>服务档位
            <input id="editor-capsule-service-tier" value={selectedRow.serviceTier ?? ""} maxLength={60}
              onChange={event => updateRow(selectedRow.id, { serviceTier: event.currentTarget.value })} />
          </label>
          <label className={fieldStyles.field}>每任务耗时（分钟）
            <input id="editor-capsule-task-minutes" type="text" inputMode="decimal" value={selectedRow.taskMinutes ?? ""}
              onChange={event => updateRow(selectedRow.id, { taskMinutes: event.currentTarget.value })} />
          </label>
          <label className={fieldStyles.field}>API 状态
            <select id="editor-capsule-api" value={selectedRow.publicApi}
              onChange={event => updateRow(selectedRow.id, { publicApi: event.currentTarget.value as EditableRow["publicApi"] })}>
              <option value="true">公开 API</option>
              <option value="false">无公开 API</option>
              <option value="null">未标注</option>
            </select>
          </label>
          <label className={fieldStyles.field}>精选
            <input type="checkbox" id="editor-capsule-featured" checked={Boolean(selectedRow.featured)}
              onChange={event => updateRow(selectedRow.id, { featured: event.currentTarget.checked })} />
          </label>
          <div className={fieldStyles.field}>
            <label htmlFor="editor-capsule-color">行色</label>
            <div className={fieldStyles.toolRow}>
              <input id="editor-capsule-color" type="color"
                value={rankingFieldColor(selectedRow, props.board.artwork, modelColors, colors[selectedRow.provider])}
                onChange={event => updateRow(selectedRow.id, { customColor: event.currentTarget.value })} />
              {selectedRow.customColor !== undefined && <button type="button" id="editor-capsule-reset-color" className={styles.chipBtn}
                onClick={() => updateRow(selectedRow.id, { customColor: undefined })}>恢复行色</button>}
            </div>
          </div>
          <div className={styles.actions}>
            <button type="button" id="editor-capsule-remove-row" className={`${styles.chipBtn} ${styles.dangerBtn}`}
              disabled={rows.length < 2} onClick={onBoardAction(() => removeRow(selectedRow.id))}>删除模型</button>
          </div>
        </div>}
        <div className={styles.actions}>
          {recoveryActions}
          <button type="button" id="editor-capsule-cancel" onClick={requestClose} disabled={saving}>取消</button>
          <button type="button" id="editor-save" className={styles.darkBtn} onClick={handleSave} disabled={saving || paste.pending}>保存并应用</button>
        </div>
      </ModelCapsuleEditor>
    );
  }

  return (
    <EditorDrawer onCancel={requestClose}>
        {discardDialog}
        <div className={fieldStyles.editorHead}>
          <div>
            <h2 id="editor-drawer-title">自定义榜单编辑器</h2>
            <LogoWriteFeedback writes={editor.logoWrites} />
          </div>
          <div className={fieldStyles.toolRow}>
            <button type="button" id="editor-open-model-capsules" className={styles.chipBtn} onClick={() => setBatchMode(false)} disabled={saving}>
              编辑模型
            </button>
            <button id="editor-batch-close" type="button" className={styles.iconBtn} onClick={requestClose} disabled={saving} aria-label="关闭编辑器">
              <X size={16} /> 关闭
            </button>
          </div>
        </div>

        <div className={fieldStyles.editorBody} inert={saving}>
          {invalidName && <p className={styles.error} role="alert">第 {invalidName.index + 1} 行模型名称尚未保存。{invalidName.error}</p>}
          {error && <p className={styles.error} role="alert">{error}</p>}
          {feedback && (
            <div id="editor-paste-feedback" className={styles.notice} role="status">
              <span>{feedback}</span>
              <button type="button" className={styles.chipBtn} onClick={() => setFeedback("")}>知道了</button>
            </div>
          )}

          <section className={fieldStyles.editorSection}>
            <h3>榜单元信息</h3>
            <div className={fieldStyles.metaGrid}>
              <label className={fieldStyles.field}>
                榜单标题
                <input id="editor-title" type="text" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} />
              </label>
              <label className={fieldStyles.field}>
                核心指标名称
                <input id="editor-metric" type="text" value={metric} onChange={(event) => setMetric(event.target.value)} maxLength={50} />
              </label>
              <label className={fieldStyles.field}>
                排名方向
                <select id="editor-sort-direction" value={sortDirection}
                  onChange={(event) => setSortDirection(event.target.value === "asc" ? "asc" : "desc")}>
                  <option value="desc">越高越好</option>
                  <option value="asc">越低越好</option>
                </select>
              </label>
              <label className={fieldStyles.field}>
                副轴名称与单位
                <input id="editor-cost-label" type="text" value={costLabel} onChange={(event) => setCostLabel(event.target.value)} maxLength={60} placeholder="如 每任务成本（USD） / Latency (ms)" />
              </label>
              <label className={fieldStyles.field}>
                数据来源说明
                <input id="editor-source" type="text" value={source} onChange={(event) => setSource(event.target.value)} maxLength={160} />
              </label>
              <label className={fieldStyles.field}>
                来源链接（无链接填 #）
                <input id="editor-source-url" type="text" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} maxLength={2048} />
              </label>
            </div>
          </section>

          <RankingPaste prefix="editor" session={paste} dataset={pasteTarget} draftCount={rows.filter(hasModelData).length}
            savedDataset={props.savedDataset} draftSources={[labels.drafts]}
            scoreSuffix="" onStart={() => { setError(""); setFeedback(""); }} onReady={applyPaste} />

          <OverviewModelTable editor={editor} />
          <ProviderSwatches rows={rows} title="厂商配色与 Logo" artwork={editor.artwork} logos={editor.logoWrites}
            palette={{ values: colors, update: (provider, color) => editor.setColors(previous => ({ ...previous, [provider]: color })) }}
            actions={Object.keys(colors).length > 0 && <button type="button" className={styles.chipBtn} onClick={() => editor.setColors({})}>
              <RotateCcw size={13} /> 恢复默认厂商色
            </button>} />
        </div>

        <div className={styles.editorFoot}>
          <span className={styles.scoreCaption}>{dirty || invalidName ? "有未保存的修改" : "保存并应用后，榜单会保存在当前浏览器。"}</span>
          <div className={styles.actions}>
            {recoveryActions}
            <button id="editor-batch-cancel" type="button" onClick={requestClose} disabled={saving}>取消</button>
            <button type="button" id="editor-save" className={styles.darkBtn} onClick={handleSave} disabled={saving || paste.pending}>保存并应用</button>
          </div>
        </div>
    </EditorDrawer>
  );
}
