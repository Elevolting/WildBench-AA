import { paintValue } from "../../../../shared/figure-style";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { onBoardAction } from "../../board-action";
import type { ChartMeasure, MetricChartSpec, ValueFormat } from "../../../../shared/charts/chart-spec";
import type { ColorPaletteMode } from "../../color-palette";
import { matrixThemes as MATRIX_THEMES, type MatrixPresentation } from "../../../../shared/matrix-presentation";
import type { MatrixAppearance, MatrixDraft } from "../../matrix-store";
import { MatrixTextInput } from "./studio-matrix-inputs";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import { isScoreMeasure } from "../../weighted-ranking";
import styles from "../../builder.module.css";
import fieldStyles from "../../editor-fields.module.css";
import motion from "../../motion.module.css";

interface ColumnActions {
  addMeasure: () => void;
  removeMeasure: (index: number) => void;
  editMeasureLabel: (index: number, label: string) => string | null;
  updateMeasure: (index: number, patch: Partial<ChartMeasure>) => Promise<void>;
  updateScoring: (patch: Partial<Pick<MatrixDraft, "completeOnly" | "sortByWeighted">>) => void;
  resetWeights: () => void;
  updateWeight: (index: number, weight: number) => void;
  updatePresentation: (patch: Partial<MatrixPresentation>) => void;
  setError: (message: string) => void;
}

export function MatrixColumnInspector({ visuals, draftId, actions }: {
  visuals: MatrixVisuals;
  draftId: string | null;
  actions: ColumnActions;
}) {
  const { spec, sortByWeighted } = visuals.draft;
  const { viewMode } = visuals.presentation;
  const { completeOnly, displayAverage, hasMetadata, isNormalizedWeighted, totalWeight, effectiveWeights } = visuals.publication;
  const { addMeasure, removeMeasure, editMeasureLabel, updateMeasure, updateScoring,
    resetWeights, updateWeight, updatePresentation, setError } = actions;
  return (
    <div className={`${motion.stackedContent} ${motion.panelSwitch}`}>
      <section className={fieldStyles.editorSection}>
        <h3>
          <span>基准列配置（{spec.measures.length} 列）</span>
          <button type="button" id="studio-matrix-add-col" className={styles.chipBtn} onClick={addMeasure}>
            <Plus size={13} /> 添加基准列
          </button>
        </h3>
        <div className={fieldStyles.matrixColList}>
          {spec.measures.map((measure, idx) => (
            <div key={idx} className={fieldStyles.matrixColRow}>
              <MatrixTextInput maxLength={60}
                id={`studio-matrix-measure-label-${idx}`}
                label={`第 ${idx + 1} 列基准名`}
                value={measure.label}
                onCommit={label => {
                  const issue = editMeasureLabel(idx, label);
                  if (issue) setError(issue);
                }}
              />
              <select
                aria-label={`第 ${idx + 1} 列单位`}
                id={`studio-matrix-measure-format-${idx}`}
                value={measure.format}
                onChange={(e) => updateMeasure(idx, { format: e.target.value as ValueFormat })}
              >
                <option value="percent">百分比 (%)</option>
                <option value="number">纯数字</option>
                <option value="usd">美元 ($)</option>
                {measure.format === "date" && <option value="date">日期</option>}
              </select>
              <select
                aria-label={`第 ${idx + 1} 列方向`}
                id={`studio-matrix-measure-direction-${idx}`}
                value={measure.better}
                onChange={(e) => updateMeasure(idx, { better: e.target.value as "higher" | "lower" })}
              >
                <option value="higher">越高越好</option>
                <option value="lower">越低越好</option>
              </select>
              <button type="button" id={`studio-matrix-remove-col-${idx}`} className={`${styles.chipBtn} ${styles.dangerBtn}`} onClick={onBoardAction(() => removeMeasure(idx))} aria-label={`删除列 ${measure.label}`}>
                <Trash2 size={13} />
              </button>
              {(viewMode === "overlay-gain" || viewMode === "raw-stack") && isScoreMeasure(measure) && <label>
                {viewMode === "overlay-gain" ? "比较指标" : "组成项所属总量"}
                <input key={`${draftId}-${viewMode}-${idx}-${measure.label}`} id={`studio-matrix-quantity-${idx}`}
                  maxLength={80} defaultValue={viewMode === "overlay-gain" ? measure.comparisonGroup : measure.componentOf}
                  onBlur={event => {
                    const key = viewMode === "overlay-gain" ? "comparisonGroup" : "componentOf";
                    const value = event.currentTarget.value.trim() || undefined;
                    if (measure[key] !== value) updateMeasure(idx, { [key]: value });
                  }} />
              </label>}
            </div>
          ))}
        </div>
      </section>
      <section className={fieldStyles.editorSection}>
        <h3>自定义加权排榜（实时重算）</h3>
        <div className={fieldStyles.toolRow}>
          <label className={styles.chipBtn} style={{ cursor: "pointer" }}>
            <input
              type="checkbox"
              id="studio-matrix-sort-weighted"
              checked={sortByWeighted}
              onChange={(e) => updateScoring({ sortByWeighted: e.target.checked })}
              style={{ marginRight: 4 }}
            />
            按加权分排序
          </label>
          <label className={styles.chipBtn}><input type="checkbox" id="studio-matrix-complete-only" checked={completeOnly}
            onChange={event => updateScoring({ completeOnly: event.target.checked })} /> 仅完整记录参与综合排名</label>
          <button type="button" id="studio-matrix-reset-weights" className={styles.chipBtn} onClick={resetWeights}>
            <RotateCcw size={12} /> 等权
          </button>
          <label className={styles.chipBtn} style={{ cursor: "pointer" }}>
            <input
              type="checkbox"
              id="studio-matrix-show-weighted"
              checked={displayAverage}
              disabled={hasMetadata}
              onChange={(e) => updatePresentation({ showAverage: e.target.checked })}
              style={{ marginRight: 4 }}
            />
            显示加权分列
          </label>
        </div>
        <p className={styles.scoreCaption}>
          {completeOnly && "仅正权重计分列全部有值的行参与综合排名和综合分计算。"}
          {!isNormalizedWeighted
            ? "当前启用基准同单位且均为越高越好，按权重直接计算加权均分；拖至 0 可临时剔除该基准。"
            : `${visuals.publication.weightedUnitNote ?? "混合单位或含“越低越好”指标，"}按${completeOnly ? "完整计分行" : "全部可见行"}逐列归一化至 0–100 后加权汇总。`}
        </p>
        <div className={fieldStyles.weightGrid}>
          {spec.measures.map((measure, idx) => {
            const pct = totalWeight > 0 ? Math.round((effectiveWeights[idx] / totalWeight) * 100) : 0;
            return (
              <div key={idx} className={fieldStyles.weightRow}>
                <span title={measure.label}>{measure.label}</span>
                <input
                  type="range"
                  id={`studio-matrix-weight-${idx}`}
                  aria-label={`${measure.label} 权重`}
                  min={0}
                  max={100}
                  step={5}
                  disabled={!isScoreMeasure(measure)}
                  value={effectiveWeights[idx]}
                  onChange={(e) => updateWeight(idx, Number(e.target.value))}
                />
                <strong>{pct}%</strong>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

interface StyleActions {
  updateMetadata: (patch: Partial<Pick<MetricChartSpec, "title" | "source" | "description">>) => void;
  updatePresentation: (patch: Partial<MatrixPresentation>) => void;
  updateAppearance: (patch: Partial<MatrixAppearance>) => Promise<boolean>;
  selectHighlight: (role: "protagonistIndex" | "comparisonIndex", value: string) => void;
}

export function MatrixStyleInspector({ visuals, actions }: { visuals: MatrixVisuals; actions: StyleActions }) {
  const { spec, appearance: { paletteMode, protagonistIndex, comparisonIndex } } = visuals.draft;
  const { theme, cellStyle, footerMode, showSubtitle } = visuals.presentation;
  const customBackground = paintValue(visuals.comparisonProps.figureStyle, "background");
  const customPalette = paintValue(visuals.comparisonProps.figureStyle, "palette");
  const { rowLabels } = visuals;
  const { updateMetadata, updatePresentation, updateAppearance, selectHighlight } = actions;
  return (
    <section className={`${fieldStyles.editorSection} ${motion.panelSwitch}`}>
      <h3>对比表标题与来源（自动保存至本机）</h3>
      <label className={fieldStyles.field}>
        主标题
        <MatrixTextInput maxLength={100} id="studio-matrix-title" label="对比表标题" value={spec.title}
          onCommit={(title) => updateMetadata({ title })} />
      </label>
      <label className={fieldStyles.field}>
        数据来源说明
        <MatrixTextInput maxLength={200} id="studio-matrix-source" label="数据来源" value={spec.source}
          onCommit={(source) => updateMetadata({ source })} />
      </label>
      <label className={fieldStyles.field}>
        副标题 / 口径说明
        <MatrixTextInput maxLength={380} id="studio-matrix-description" label="对比表说明" value={spec.description}
          onCommit={(description) => updateMetadata({ description })} />
      </label>
      <div className={fieldStyles.metaGrid}>
        <select
          id="studio-matrix-theme" disabled={Boolean(customBackground)}
          aria-label="对比表主题皮肤"
          className={styles.boardSelect}
          value={customBackground ? "figure" : theme}
          onChange={(e) => updatePresentation({ theme: e.target.value as MatrixPresentation["theme"] })}
        >
          {customBackground && <option value="figure" disabled>作品底色 {customBackground}</option>}
          {MATRIX_THEMES.map((item) => (
            <option key={item.id} value={item.id}>皮肤：{item.label}</option>
          ))}
        </select>
        <select id="studio-matrix-palette" disabled={Boolean(customPalette)} className={styles.boardSelect} aria-label="配色" value={customPalette ? "figure" : paletteMode}
          onChange={event => updateAppearance({ paletteMode: event.target.value as ColorPaletteMode })}>
          {customPalette && <option value="figure" disabled>作品色板 · {customPalette.length} 色</option>}
          <option value="provider">配色：按厂商色</option><option value="distinct">配色：高区分度多彩</option><option value="protagonist">配色：主角撞色</option>
          <option value="protagonist-brand">配色：主模型与对照用厂商色，其余淡灰</option>
          <option value="duo">配色：主模型蓝 / 对照版本绿</option>
        </select>
        <select id="studio-matrix-protagonist" className={styles.boardSelect} aria-label="主模型" value={protagonistIndex ?? ""}
          onChange={event => selectHighlight("protagonistIndex", event.target.value)}>
          <option value="">主模型：无</option>
          {rowLabels.map((label, index) => <option key={index} value={index} disabled={comparisonIndex === index}>主模型：{label}</option>)}
        </select>
        <select id="studio-matrix-comparison" className={styles.boardSelect} aria-label="对照版本" value={comparisonIndex ?? ""}
          onChange={event => selectHighlight("comparisonIndex", event.target.value)}>
          <option value="">对照版本：无</option>
          {rowLabels.map((label, index) => <option key={index} value={index} disabled={protagonistIndex === index}>对照版本：{label}</option>)}
        </select>
        <select
          id="studio-matrix-cell-style"
          aria-label="单元格呈现样式"
          className={styles.boardSelect}
          value={cellStyle}
          onChange={(e) => updatePresentation({ cellStyle: e.target.value as MatrixPresentation["cellStyle"] })}
        >
          <option value="academic">单元格：学术最优高亮</option>
          <option value="heatmap">单元格：列内热力色阶</option>
          <option value="bars">单元格：内联数据条</option>
        </select>
        <select
          id="studio-matrix-export-footer"
          aria-label="底部来源栏"
          className={styles.boardSelect}
          value={footerMode}
          onChange={(e) => updatePresentation({ footerMode: e.target.value as typeof footerMode })}
        >
          <option value="export-hide">底部来源栏：仅导出隐藏</option>
          <option value="hidden">底部来源栏：全部隐藏</option>
          <option value="show">底部来源栏：全部显示</option>
        </select>
        <select
          id="studio-matrix-show-subtitle"
          aria-label="副标题说明"
          className={styles.boardSelect}
          value={showSubtitle ? "show" : "hidden"}
          onChange={(e) => updatePresentation({ showSubtitle: e.target.value === "show" })}
        >
          <option value="show">副标题说明：显示</option>
          <option value="hidden">副标题说明：全部隐藏</option>
        </select>
      </div>
    </section>
  );
}
