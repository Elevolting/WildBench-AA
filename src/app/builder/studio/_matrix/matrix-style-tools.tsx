import { nativeFigureTableRowKey, nativeMatrixFigureColumnKey, nativeMatrixFigureUnit } from "../../../../shared/figure-frame";
import { withFigureFrame } from "../../../../shared/figure-style";
import { FigureFrameEditor } from "../../figure-frame-editor";
import { readFigureAspectGeometry, readFigureViewport } from "../../figure-frame-content";
import { MatrixStyleEditor } from "./matrix-chart-choices";
import { matrixFigureMode, matrixFigureOptions, matrixMarkerRows } from "./matrix-figure-roles";
import { type RefObject } from "react";
import { MatrixStyleInspector } from "./studio-matrix-inspectors";
import { MatrixFigurePreview } from "./studio-matrix-preview";
import fieldStyles from "../../editor-fields.module.css";
import type { MatrixEditorState } from "./matrix-editor-state";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import type { MatrixEditing } from "./studio-matrix-editing";
import type { MatrixFrameContextFocus } from "./matrix-preview-context";

export function MatrixStyleTools({ view, visuals, previewRef, selectedProperties, editing, expand }: {
  view: MatrixEditorState; visuals: MatrixVisuals; previewRef: RefObject<HTMLElement | null>;
  selectedProperties: { label: string; focus: MatrixFrameContextFocus } | null;
  editing: MatrixEditing; expand: () => void;
}) {
  const { session, styleBlocked } = view;
  const { joined, draftId, saved, presentation } = session;
  const { presetId } = saved.draft;
  const { updatePresentation, updateAppearance, selectHighlight, commitSpec } = editing;
  const { visibleIndices } = visuals.publication;
  const figure = matrixFigureOptions(presentation, visuals.comparisonProps.dark);
  const markers = matrixMarkerRows(presentation.viewMode, visibleIndices, saved.draft.appearance, visuals.publication.rankedRows);
  const table = presentation.viewMode === "table";
  const workKey = `matrix:${draftId ?? presetId}`;
  return <>
    <section className={fieldStyles.editorSection}>
      {selectedProperties?<p>{selectedProperties.focus.kind==="column"?
        "打开现有列排版，设置显示简称、列宽或小数位；不改原指标、单位、方向和实测值。":
        selectedProperties.focus.kind==="table"?"打开现有表格排版，设置密度、行高与内边距；不改原始数据。":
        "打开现有外框，设置成品比例和纸张内边距；不改原始数据或查看缩放。"}选择对象和收起不会保存。</p>:<h3>颜色与样式</h3>}
      <FigureFrameEditor initialMatrixFocus={selectedProperties?.focus} owner={workKey} libraryId={joined?.library} revision={joined?.version}
        value={presentation.figureStyle?.frame}
        slotExportHead={joined?.version && joined.id === draftId ? {
          library: joined.library, kind: "matrix", id: joined.id, version: joined.version,
        } : undefined}
        nativeMatrixTable={table}
        readAspectInk={table ? () => readFigureAspectGeometry(previewRef.current) : undefined}
        readAspectViewport={table ? () => readFigureViewport(previewRef.current) : undefined}
        tableRows={table ? saved.draft.spec.rows.flatMap((row, index) => {
          const key = nativeFigureTableRowKey(saved.draft.rowIds?.[index]);
          return key ? [{ key, label: row.name + " · " + row.provider }] : [];
        }) : undefined}
        rankMeasures={table ? saved.draft.spec.measures.flatMap((m, i) => {
          const key = nativeMatrixFigureColumnKey(saved.draft.columnIds?.[i], m);
          return key ? [{ key, label: m.label, unit: nativeMatrixFigureUnit(m), numeric: m.format !== "date" }] : [];
        }) : undefined}
        renderPreview={table ?
          (frame, placement, referenceWidth) => <MatrixFigurePreview source={visuals} style={withFigureFrame(presentation.figureStyle, frame)} placement={placement} referenceWidth={referenceWidth} /> : undefined}
        disabled={styleBlocked}
        onApply={frame => {
          if (session.applyFigure(withFigureFrame(presentation.figureStyle, frame)) === false) {
            throw new Error("矩阵仍有未完成的保存，请确认后再应用外框。");
          }
        }} />
      {!selectedProperties && <><MatrixStyleEditor onOpen={expand} groups={presentation.viewMode === "group" ? saved.draft.spec.measures : undefined}
        workKey={workKey} workTitle={saved.draft.spec.title} libraryId={joined?.library}
        revision={joined?.version} confirmedUndo={session.figures.confirmedUndo}
        {...figure} value={presentation.figureStyle}
        mode={matrixFigureMode(presentation.viewMode, visuals.publication.rankedRows.length)}
        rows={figure.mode !== "matrix" ? undefined : saved.draft.rowIds?.map((id, i) => {
          const pinnedColor = saved.draft.appearance.rowColorOverrides[`row-${i}`];
          const offPlot = markers.has(i) ? undefined : saved.draft.spec.rows[i].hidden
            ? "请先在批量表格显示此行，再选择它改色。"
            : "请先切换到「论文对比大表」，再选择它改色。";
          return { id, label: visuals.rowLabels[i], offPlot, pinnedColor, originalColor: pinnedColor ?? visuals.baseRowColors[i] };
        })}
        renderPreview={style => <MatrixFigurePreview source={visuals} style={style} />}
        disabled={styleBlocked}
        onApply={next => session.applyFigure(next)} />
      {figure.mode === "ink" && <small>强调色用于最高分曲线。曲线随权重显示当时的最高分，并不固定代表某个模型。</small>}
      {figure.mode === "palette" && <small>色板在本图中表示{presentation.viewMode === "coverage" ? "参评状态" : "名次区间"}，单行颜色仅在按模型着色的图中显示。</small>}
      {presentation.figureStyle?.localOnly && <small>只覆盖指定行，其余模型沿用原皮肤与配色。</small>}
      {presentation.figureStyle?.applied && <small>只应用手动调整的样式，其余沿用原皮肤与配色。</small>}
      {presentation.figureStyle && !presentation.figureStyle.localOnly && !presentation.figureStyle.applied && <small>作品样式优先于皮肤。单行覆盖优先于原行色和色板。恢复默认可重新使用原设置。</small>}
      </>}
    </section>
    {!selectedProperties && <MatrixStyleInspector key={session.sessionKey} visuals={visuals}
      actions={{ updatePresentation, updateAppearance, selectHighlight,
        updateMetadata: patch => commitSpec(current => ({ ...current, ...patch })) }} />}
  </>;
}
