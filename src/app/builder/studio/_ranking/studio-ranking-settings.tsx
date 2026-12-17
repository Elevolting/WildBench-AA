import { frameData, framePaint, framePaperStyle } from "../../figure-frame-render";
import paper from "../../figure-frame-layout.module.css";
import { FigureFrameEditor } from "../../figure-frame-editor";
import { paintValue, withFigureFrame } from "../../../../shared/figure-style";
import { FrameContent, readFigureAspectGeometry, readFigureViewport } from "../../figure-frame-content";
import { ChartSubBar } from "../../score-chart";
import { RankingArtworkSource, StudioRankingPlot } from "./studio-ranking-preview";
import { MatrixArtworkContext } from "../../matrix-artwork";
import { FigureStyleEditor } from "../../figure-style-editor";
import { chartLabelsFor } from "../../_leaderboards/ranking-chart-labels";
import { scopedFigure } from "../../figure-scope";
import { figureCardStyle, figureDark, rankingFigureMode, rankingPaint, studioFigure, studioFigureDefaults } from "../../figure-paint";
import { meanScore } from "../../ranking-publication";
import { ImagePlus, Palette } from "lucide-react";
import { rankingThemes } from "../../../../shared/ranking-presentation";
import { type ScatterLabelMode } from "../../cost-chart";
import { getCustomProvider, useCustomProviders } from "../../custom-logos";
import { type WatermarkPosition } from "../../leaderboard-store";
import type { StudioScoreSuffix } from "../../model-ranking";
import { rankingProviderBrand } from "../../_leaderboards/ranking-artwork";
import styles from "../../builder.module.css";
import motion from "../../motion.module.css";
import type { StudioRankingEditor } from "./studio-ranking-editor";
import type { RankingAppearance } from "./use-ranking-appearance";
import type { StudioRankingRows } from "./studio-ranking-rows";
import type { StudioPublication } from "./use-studio-publication";

interface PanelProps {
  editor: StudioRankingEditor;
  appearance: RankingAppearance;
  publication: StudioPublication;
}

export function StudioRankingStyle({ editor, appearance, publication, resetRowColors, onStyleOpen }: PanelProps & {
  resetRowColors: StudioRankingRows["resetRowColors"];
  onStyleOpen: () => void;
}) {
  const { dataset } = editor;
  const { presentation, patch: style, saveStudioPreview, updateGenerationArrow, watermarkPosition, generationArrow } = appearance;
  const { theme, paletteMode, labelPosition, orientation, previewWidth, barRadius, showGrid,
    footerMode, showWatermark, showSubtitle, watermarkText } = presentation;
  const { formatStudioScore, arrowEndpoints, arrowEndpointsVisible, scoreSuffix, previewTab, displayModels } = publication;
  const scope = editor.numberScope();
  const libraryId = scope?.library;
  const labels = chartLabelsFor(dataset.models);
  const custom = presentation.figureStyle && !presentation.figureStyle.localOnly && !presentation.figureStyle.applied;
  const customBackground = paintValue(presentation.figureStyle, "background");
  const customPalette = paintValue(presentation.figureStyle, "palette");
  const customLabels = paintValue(presentation.figureStyle, "labelPosition");
  const customRadius = paintValue(presentation.figureStyle, "radius");
  const usage = rankingPaint(previewTab);
  const covered = new Set(presentation.figureStyle?.rowColors?.map(entry => entry.id));
  const protectedRows = dataset.models.some(row => row.rowId && covered.has(row.rowId));
  const canReset = dataset.models.some(row => row.customColor && !(row.rowId && covered.has(row.rowId)));
  const selectedIds = new Set(displayModels.map(row => row.rowId));
  const rows = dataset.models.flatMap(({ rowId, customColor, hidden }, index) => {
    const originalColor = publication.coloredRows[index].color;
    const offPlot = rowId && publication.figureTargets.has(rowId) ? undefined
      : hidden ? "请先在批量表格显示此行，再选择它改色。"
        : !selectedIds.has(rowId) ? "请先切换到「显示全部」，再选择它改色。"
          : "请先切换到「排名柱图」，再选择它改色。";
    return rowId ? [{ id: rowId, label: labels[index].full, originalColor, offPlot,
      pinnedColor: usage === "marker" ? originalColor : customColor }] : [];
  });
  const mode = rankingFigureMode(previewTab, orientation);
  const displayStyle = scopedFigure(mode, presentation.figureStyle, publication.figureTargets);
  return (
    <div className={`${motion.stackedContent} ${motion.panelSwitch}`}>
      <section className={styles.editorSection}>
        <h3>颜色与样式</h3>
        <FigureStyleEditor workKey={`ranking:${editor.activeBoard.id}`} workTitle={editor.dataset.title} libraryId={libraryId} rows={usage !== "aggregate" ? rows : undefined}
          onOpen={onStyleOpen} revision={scope?.version} confirmedUndo={appearance.figures.confirmedUndo}
          value={presentation.figureStyle} mode={mode}
          defaults={{ ...studioFigureDefaults(theme), ...(previewTab === "index" && { labelPosition, radius: barRadius }) }} onApply={next => appearance.applyFigure(next)}
          disabled={appearance.saving || appearance.failed || appearance.activeNumberDraft || Boolean(editor.activeSave)}
          renderPreview={draft => {
            const rawStyle = scopedFigure(mode, draft, publication.figureTargets);
            const figureStyle = studioFigure(rawStyle, theme);
            const dark = figureDark(figureStyle, theme === "dark");
            if (!displayModels.length) return <p>名单为空。添加或显示模型后即可预览。</p>;
            return <MatrixArtworkContext.Provider value={editor.activeBoard.artwork}>
              <div className={styles.aaCard} data-figure-thumbnail={["index", "gap", "distribution"].includes(previewTab) ? previewTab : undefined}
                data-theme={dark ? "dark" : theme === "dark" ? "aa" : theme}
                data-applied-figure={rawStyle?.version} data-figure-style={figureStyle?.version} data-figure-channels={figureStyle?.applied?.join(" ")} style={figureCardStyle(figureStyle)}>
                <StudioRankingPlot sample editor={editor} appearance={appearance}
                  publication={publication} figureStyle={rawStyle} />
              </div>
            </MatrixArtworkContext.Provider>;
          }} />
        {presentation.figureStyle && !displayStyle && <small>{presentation.figureStyle.localOnly
          ? "当前图没有匹配的单行标记，已保留原覆盖。"
          : "已保留样式，当前图不使用这些设置。"}</small>}
        {displayStyle?.localOnly && <small>只覆盖指定行，其余模型沿用原皮肤与配色。</small>}
        {displayStyle?.applied && <small>只应用手动调整的样式，其余沿用原皮肤与配色。</small>}
        {custom && <small>已应用作品样式，优先于出片皮肤。{usage === "aggregate" ? "当前图按群组统计，不使用单行覆盖。" : usage === "marker" ? "单行色作用于名称旁标记，差距条使用正负色。" : "单行覆盖优先于原行色和色板。"}恢复默认可重新使用原设置。</small>}
      </section>
      <section className={styles.editorSection}>
        <h3>{customBackground ? "作品底色 " + customBackground + " · 原皮肤已保留" : "出片主题皮肤（导出 PNG 自动匹配底色）"}</h3>
        <div className={styles.themeGrid}>
          {rankingThemes.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`studio-theme-${item.id}`} disabled={Boolean(customBackground)}
              className={styles.themeOption}
              aria-pressed={!customBackground && theme === item.id}
              onClick={() => style({ theme: item.id })}
            >
              <span className={styles.themeSwatch} style={{ background: `linear-gradient(135deg, ${item.bg} 55%, ${item.accent} 55%)` }} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </section>

      <section className={styles.editorSection}>
        <h3>图表布局与社媒画布比例</h3>
        <FigureFrameEditor sourcePlacement owner={editor.activeBoard.id} libraryId={libraryId} revision={scope?.version}
          value={presentation.figureStyle?.frame}
          shareReader={{ denseVertical: previewTab === "index" && orientation === "vertical" && displayModels.length >= 18 }}
          slotExportHead={scope?.version ? scope : undefined}
          readAspectInk={() => displayModels.length ? readFigureAspectGeometry(document.getElementById("studio-ranking-preview")) : undefined}
          readAspectViewport={() => readFigureViewport(document.getElementById("studio-ranking-preview"))}
          disabled={appearance.saving || appearance.failed || appearance.activeNumberDraft || Boolean(editor.activeSave)}
          onApply={frame => appearance.applyFigure(withFigureFrame(presentation.figureStyle, frame))}
          renderPreview={(frame, _paperPreview, referenceWidth) => {
            if (!displayModels.length) return <p>名单为空。添加或显示模型后即可预览。</p>;
            const authored = withFigureFrame(presentation.figureStyle, frame);
            const rawStyle = scopedFigure(mode, authored, publication.figureTargets);
            const previewStyle = studioFigure(framePaint(rawStyle, frame), theme);
            const sourceBlock = <RankingArtworkSource source={publication.source} footerMode={footerMode} frame={frame} sample />;
            return <MatrixArtworkContext.Provider value={editor.activeBoard.artwork}>
              <section className={`${styles.aaCard} ${paper.paper}`} {...frameData(frame)} inert
                data-theme={figureDark(previewStyle, theme === "dark") ? "dark" : theme === "dark" ? "aa" : theme}
                style={{ ...figureCardStyle(previewStyle), ...framePaperStyle(frame) }}>
                <FrameContent frame={frame} referenceWidth={referenceWidth}>
                  {frame.source === "top" && sourceBlock}
                  <StudioRankingPlot sample editor={editor} appearance={{ ...appearance, presentation: { ...presentation, figureStyle: authored } }}
                    publication={publication} figureStyle={rawStyle} />
                  {frame.watermark === "bottom" && <ChartSubBar styleOptions={publication.watermarkOptions} />}
                  {frame.source !== "top" && sourceBlock}
                </FrameContent>
              </section>
            </MatrixArtworkContext.Provider>;
          }} />
        <div className={styles.metaGrid}>
          <label className={styles.field}>
            配色模式
            <select id="studio-palette-mode" disabled={customPalette !== undefined} value={customPalette === undefined ? paletteMode : "figure"} onChange={(event) => style({ paletteMode: event.target.value as typeof paletteMode })}>
              {customPalette !== undefined && <option value="figure" disabled>作品色板 · {customPalette.length} 色</option>}
              <option value="provider">按厂商色</option>
              <option value="distinct">高区分度多彩色板</option>
              <option value="protagonist">主角撞色</option>
              <option value="protagonist-brand">主角厂商或模型卡色</option>
            </select>
          </label>
          <label className={styles.field}>
            数值标签位置
            <select id="studio-label-position" disabled={customLabels !== undefined} value={customLabels === undefined ? labelPosition : "figure"} onChange={(event) => style({ labelPosition: event.target.value as typeof labelPosition })}>
              {customLabels !== undefined && <option value="figure" disabled>作品样式 · {{ auto: "自动", top: "顶部", inside: "内部" }[customLabels]}</option>}
              <option value="auto">自动统一</option>
              <option value="top">全部柱顶</option>
              <option value="inside">全部柱内</option>
            </select>
          </label>
          {dataset.models.some(({ customColor }) => customColor !== undefined) && (
            <div className={styles.field}>
              <button type="button" id="studio-reset-model-colors" className={styles.chipBtn}
                disabled={!canReset || Boolean(appearance.activeFigure)}
                aria-describedby={protectedRows ? "studio-reset-row-hint" : undefined}
                onClick={() => resetRowColors(covered)}>
                {protectedRows ? "仅重置未覆盖行色" : "重置本榜行色"}
              </button>
              {protectedRows && <small id="studio-reset-row-hint">已覆盖行的原色保留。</small>}
            </div>
          )}
          <label className={styles.field}>
            柱图方向
            <select id="studio-orientation" value={orientation} onChange={(e) => style({ orientation: e.target.value as typeof orientation })}>
              <option value="vertical">竖向柱图（AA 经典）</option>
              <option value="horizontal">横向条形图（长名 / 小红书极佳）</option>
            </select>
          </label>
          <label className={styles.field}>
            编辑区预览宽度
            <select id="studio-canvas-ratio" value={previewWidth} onChange={(e) => style({ previewWidth: e.target.value as typeof previewWidth })}>
              <option value="auto">自适应全宽</option>
              <option value="960">宽（最多 960 px）</option>
              <option value="780">中（最多 780 px）</option>
              <option value="520">窄（最多 520 px）</option>
            </select>
          </label>
          <label className={styles.field}>
            柱体圆角（px）
            <select id="studio-bar-radius" disabled={customRadius !== undefined} value={customRadius === undefined ? String(barRadius) : "figure"} onChange={(e) => style({ barRadius: Number(e.target.value) as typeof barRadius })}>
              {customRadius !== undefined && <option value="figure" disabled>作品样式 · {customRadius} px</option>}
              <option value="0">0px 直角（学术硬朗）</option>
              <option value="4">4px（AA 原版圆角）</option>
              <option value="8">8px（柔和胶囊）</option>
            </select>
          </label>
          <label className={styles.field}>
            辅助网格线
            <select id="studio-show-grid" value={showGrid ? "on" : "off"} onChange={(e) => style({ showGrid: e.target.value === "on" })}>
              <option value="on">显示虚线网格</option>
              <option value="off">隐藏网格（更纯净）</option>
            </select>
          </label>
          <label className={styles.field}>
            底部来源栏
            <select id="studio-export-footer" value={footerMode} onChange={(e) => style({ footerMode: e.target.value as typeof footerMode })}>
              <option value="export-hide">仅导出隐藏</option>
              <option value="hidden">预览和导出都隐藏</option>
              <option value="show">预览和导出都显示</option>
            </select>
          </label>
          <label className={styles.field}>
            水印显示
            <select id="studio-show-watermark" value={showWatermark ? "show" : "hidden"} onChange={(e) => style({ showWatermark: e.target.value === "show" })}>
              <option value="show">显示</option>
              <option value="hidden">预览和导出都隐藏</option>
            </select>
          </label>
          <label className={styles.field}>
            整行副标题
            <select id="studio-show-subtitle" value={showSubtitle ? "show" : "hidden"} onChange={(e) => style({ showSubtitle: e.target.value === "show" })}>
              <option value="show">显示</option>
              <option value="hidden">预览和导出都隐藏</option>
            </select>
          </label>
        </div>
      </section>

      <section className={styles.editorSection}>
        <h3>代际箭头</h3>
        <label className={styles.field}>
          显示代际箭头
          <select id="studio-generation-arrow-enabled" value={generationArrow.enabled ? "on" : "off"}
            onChange={(event) => updateGenerationArrow({ enabled: event.currentTarget.value === "on" })}>
            <option value="off">关闭</option>
            <option value="on">开启</option>
          </select>
        </label>
        <div className={styles.metaGrid}>
          {([
            ["from", "FROM 旧版", generationArrow.to],
            ["to", "TO 新版", generationArrow.from],
          ] as const).map(([endpoint, label, other]) => (
            <label key={endpoint} className={styles.field}>
              {label}
              <select id={`studio-generation-arrow-${endpoint}`} value={generationArrow[endpoint]}
                onChange={(event) => updateGenerationArrow({ [endpoint]: event.currentTarget.value })}>
                <option value="">选择模型行</option>
                {dataset.models.map((model, index) => model.rowId && (
                  <option key={model.rowId} value={model.rowId} disabled={model.rowId === other}>
                    {index + 1}. {model.name} · {model.provider} · {formatStudioScore(model.score)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        {arrowEndpoints && !arrowEndpointsVisible && (
          <p data-testid="studio-generation-arrow-filtered">当前显示范围未包含两端模型，箭头已隐藏。</p>
        )}
      </section>

      <section className={styles.editorSection}>
        <h3>数值单位后缀与自定义水印</h3>
        <div className={styles.metaGrid}>
          <label className={styles.field}>
            数值显示后缀
            <select id="studio-score-suffix" value={scoreSuffix} onChange={event => saveStudioPreview({ scoreSuffix: (event.target.value as StudioScoreSuffix) || undefined })}>
              <option value="">无后缀（如 65）</option>
              <option value="%">百分比（如 96.4%）</option>
              <option value=" 分">分（如 94 分）</option>
              <option value=" Elo">Elo（如 1,527 Elo）</option>
              <option value=" tok/s">速度（如 2,450 tok/s）</option>
              <option value=" ms">延迟（如 120 ms）</option>
            </select>
          </label>
          <label className={styles.field}>
            水印文字
            <input
              id="studio-watermark-input"
              type="text"
              value={watermarkText}
              onChange={e => appearance.editText({ watermarkText: e.target.value })} onBlur={appearance.flushText}
              placeholder="WildBench-AA"
              maxLength={40}
            />
          </label>
          <label className={styles.field}>
            水印位置
            <select id="studio-watermark-position" value={watermarkPosition} onChange={(event) => {
              const position = event.currentTarget.value as WatermarkPosition;
              appearance.setWatermarkPosition(position);
            }}>
              <option value="left">顶部左侧</option>
              <option value="center">顶部居中</option>
              <option value="right">顶部右侧</option>
            </select>
            <small>按图表内容宽度对齐，导出画布留白不计入。</small>
          </label>
        </div>
      </section>
    </div>
  );
}

export function StudioRankingAxes({ editor, appearance, publication, openProviders }: PanelProps & {
  openProviders?: () => void;
}) {
  useCustomProviders();
  const { activeBoard, dataset, logoWrites } = editor;
  const { customColors } = activeBoard;
  const { patch: style, presentation: { referenceLabel: refLabel, xScaleMode, yBaselineMode } } = appearance;
  const { displayModels, labelMode } = publication;
  const activeProviders = [...new Set(dataset.models.map((model) => model.provider.trim()).filter(Boolean))];
  function setMeanReferenceLine() {
    if (!displayModels.length) return;
    const avg = meanScore(displayModels);
    appearance.reference.discard();
    style({ referenceValue: Number(avg.toPrecision(15)), referenceLabel: `选取时均值（${displayModels.length} 项）` });
  }

  return (
    <div className={`${motion.stackedContent} ${motion.panelSwitch}`}>
      <section className={styles.editorSection}>
        <h3>
          <span>参考线 / 及格线 / 均值线</span>
          <button type="button" id="studio-ref-mean" className={styles.chipBtn} onClick={setMeanReferenceLine}
            disabled={!displayModels.length} title="按当前发布名单计算并固定参考值。更改数据后可重新计算。">
            取名单均值（{displayModels.length} 项）
          </button>
        </h3>
        <div className={styles.metaGrid}>
          <label className={styles.field}>
            参考线数值（留空关闭）
            <input
              id="studio-ref-value"
              type="text"
              value={appearance.reference.text} aria-invalid={Boolean(appearance.reference.error)}
              onChange={e => appearance.reference.edit(e.target.value)}
              onBlur={appearance.commitReference}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") appearance.reference.discard();
              }}
              placeholder="如 60 或 1500"
            />
          </label>
          <label className={styles.field}>
            参考线标注文字
            <input
              id="studio-ref-label"
              type="text"
              value={refLabel}
              maxLength={160} onChange={e => appearance.editText({ referenceLabel: e.target.value })} onBlur={appearance.flushText}
              placeholder="如 人类基线 / 行业均值"
            />
          </label>
        </div>
      </section>

      <section className={styles.editorSection}>
        <h3>散点图 X / Y 坐标轴与标签</h3>
        <div className={styles.studioAxisRow}>
          <label className={styles.field}>
            X 轴尺度
            <select id="studio-scatter-scale" value={xScaleMode} onChange={(event) => style({ xScaleMode: event.target.value as typeof xScaleMode })}>
              <option value="log">对数（Log）</option>
              <option value="linear">线性（Linear）</option>
            </select>
          </label>
          <label className={styles.field}>
            Y 轴基线
            <select id="studio-scatter-baseline" value={yBaselineMode} onChange={(event) => style({ yBaselineMode: event.target.value as typeof yBaselineMode })}>
              <option value="auto">智能基线</option>
              <option value="zero">从 0 开始</option>
            </select>
          </label>
          <label className={styles.field}>
            散点标签
            <select id="studio-scatter-labels" value={labelMode} onChange={(event) => style({ labelPreference: event.target.value as ScatterLabelMode })}>
              <option value="none">纯点图</option>
              <option value="frontier">仅帕累托前沿</option>
              <option value="all">全部标注</option>
            </select>
          </label>
        </div>
      </section>

      {activeProviders.length > 0 && (
        <section className={styles.editorSection}>
          <h3>
            <span>当前榜单厂商配色与 Logo</span>
            {openProviders && <button type="button" className={styles.chipBtn} onClick={openProviders}>
              <Palette size={13} /> 打开 189 家厂商库
            </button>}
          </h3>
          <div className={styles.colorSwatches}>
            {activeProviders.map((provider) => {
              const brand = rankingProviderBrand(activeBoard.artwork, provider);
              const resolvedColor = customColors[provider] ?? brand.color;
              const entry = getCustomProvider(provider);
              return (
                <div key={provider} className={styles.colorChip}>
                  <input
                    type="color"
                    aria-label={`${provider} 配色`}
                    value={resolvedColor}
                    onChange={(event) => {
                      void editor.setProviderColor(provider, event.target.value);
                    }}
                  />
                  {brand.logo && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={brand.logo} alt="" width={16} height={16} className={styles.logoPreview} />
                  )}
                  <span>{provider}</span>
                  {brand.imported ? <small title="随 JSON 导入，仅在本作品中使用">作品素材</small> :
                  openProviders && <label className={styles.logoUploadBtn}>
                    <ImagePlus size={12} />
                    <span>{entry?.logo ? "更换" : "传 Logo"}</span>
                    <input
                      type="file"
                      accept="image/png,image/svg+xml,image/jpeg,image/webp"
                      aria-label={`上传 ${provider} Logo`} disabled={logoWrites.pending}
                      onChange={event => logoWrites.upload(provider, entry, event.currentTarget)}
                      hidden
                    />
                  </label>}
                  {openProviders && !brand.imported && entry?.logo && (
                    <button type="button" className={styles.logoResetBtn} aria-label={`移除 ${provider} 自定义 Logo`}
                      disabled={logoWrites.pending} onClick={() => logoWrites.remove(provider, entry)}>
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
