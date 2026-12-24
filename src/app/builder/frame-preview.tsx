import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from "react";
import type { FigureFrame, FigureLayoutSlot } from "../../shared/figure-frame";
import { FrameTableFitPreview, FrameTableFreezePreview, FrameTableResizePreview, type FrameTableResize } from "./chart-library/chart-preview";
import { ChoiceSelect } from "./choice-select";
import { tightenFramePaper, updateFrameField, updateFramePlotSize } from "./figure-frame-draft";
import type { FrameEditorProps } from "./figure-frame-editor";
import type { FigureAspectGeometry } from "./figure-frame-content";
import { FigurePlacementGuides } from "./figure-placement-guides";
import { FigurePlotResize, type PlotSize } from "./figure-plot-resize";
import { FrameSlotDownload } from "./frame-slot-download";
import styles from "./figure-frame-editor.module.css";

const ratios = [{ value: "auto", label: "原始画布" }, ...["16:9", "1:1", "9:16"].map(value => ({ value, label: value }))];

/** Scale an inspection copy only. Preserve the author's unscaled geometry
 * so neither advice nor a narrow dialog changes actual export layout. */
function ShareWidthSample({ authorWidth, children }: { authorWidth?: number; children: ReactNode }) {
  const view = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const [shape, setShape] = useState({ scale: 1, width: 0, height: 0 });
  useLayoutEffect(() => {
    const stage = view.current;
    const body = rail.current;
    const card = body?.firstElementChild;
    if (!stage || !body || !(card instanceof HTMLElement)) return;
    const measure = () => {
      const width = card.offsetWidth;
      const height = card.offsetHeight;
      if (width <= 0 || height <= 0 || stage.clientWidth <= 0) return;
      const scale = Math.min(390, stage.clientWidth) / width;
      setShape(prior => prior.scale === scale && prior.width === width && prior.height === height ? prior : { scale, width, height });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    observer.observe(card);
    return () => observer.disconnect();
  }, []);
  return <div ref={view} className={styles.shareStage} data-share-width-preview>
    <div className={styles.shareExtent} style={{ width: shape.width ? Math.round(shape.width * shape.scale) : undefined,
      height: shape.height ? Math.round(shape.height * shape.scale) : undefined }}>
      <div ref={rail} className={styles.shareRail} data-author-canvas-scale={shape.scale}
        style={{ width: authorWidth ?? 640, transform: "scale(" + shape.scale + ")" }}>{children}</div>
    </div>
  </div>;
}

type Mode = "freeze" | "resize" | "placement";
type Props = {
  editor: FrameEditorProps;
  id: string;
  draft: FigureFrame;
  setDraft: Dispatch<SetStateAction<FigureFrame>>;
  preview: FigureFrame | null;
  validDraft: FigureFrame | null;
  slot?: FigureLayoutSlot;
  stale: boolean;
  selected: string;
  selectedRank: boolean;
  resize: FrameTableResize;
  aspectSource?: FigureAspectGeometry;
  initialViewport?: number;
  previewRoot: RefObject<HTMLDivElement | null>;
  setNotice: (text: string) => void;
  cancelDelete: () => void;
};

export function FramePreview({ editor, id, draft, setDraft, preview, validDraft, slot, stale, selected, selectedRank,
  resize, aspectSource, initialViewport, previewRoot, setNotice, cancelDelete }: Props) {
  const { value, rankMeasures, nativeMatrixTable, disabled, readAspectInk, readAspectViewport, renderPreview, plotResize,
    shareReader, sourcePlacement, legendPlacement, watermarkPlacement, slotExportHead, readAppliedSlotCard } = editor;
  const [mode, setMode] = useState<Mode>();
  const freezeFirst = mode === "freeze";
  const resizeColumns = mode === "resize";
  const placement = mode === "placement" && !draft.tableOnly;
  const inspectingTable = freezeFirst || resizeColumns;
  const locked = !!disabled || stale;
  const savedSlot = slot && value?.layouts?.[slot];
  const [aspectViewport, setAspectViewport] = useState(initialViewport);
  const [naturalPlotEdit, setNaturalPlotEdit] = useState(false);
  const naturalPlotEligible = Boolean(plotResize && draft.ratio === "auto" && !draft.trimExtraPaper && !draft.tableOnly && !slot);
  const showNaturalPlot = naturalPlotEligible && (naturalPlotEdit || Boolean(draft.naturalPlotSize));
  const [shareReading, setShareReading] = useState(false);
  const canReadShare = Boolean(shareReader && !slot && !draft.tableOnly && draft.ratio !== "auto" && !placement);
  const showShare = canReadShare && shareReading;
  // Placement changes only the shared outer frame draft, not chart data.
  const canPlace = Boolean(renderPreview && !draft.tableOnly && (nativeMatrixTable || sourcePlacement));
  const aspectPreview = !!readAspectInk && !draft.tableOnly &&
    (value?.ratio !== draft.ratio || value?.aspectInkWidth !== draft.aspectInkWidth || value?.trimExtraPaper !== draft.trimExtraPaper);
  const paperPreview = (!!slot || aspectPreview) && !inspectingTable;
  const fit = inspectingTable || selectedRank || !!draft.rankTint || !!draft.rankOrder ||
    !!draft.tableType || !!draft.tableDecoration || !!draft.rowEmphasis;

  function toggle(next: Mode) {
    setMode(current => current === next ? undefined : next);
  }

  useEffect(() => {
    if (!readAspectViewport) return;
    let ticket = 0;
    function changed() {
      cancelAnimationFrame(ticket);
      ticket = requestAnimationFrame(() => setAspectViewport(readAspectViewport?.()));
    }
    window.addEventListener("resize", changed);
    return () => {
      cancelAnimationFrame(ticket);
      window.removeEventListener("resize", changed);
    };
  }, [readAspectViewport]);
  function changePlotSize({ width, height }: PlotSize) {
    if (locked) return;
    setDraft(prior => updateFramePlotSize(prior, { width, height }));
  }

  function tightenPaper() {
    if (!aspectSource || draft.tableOnly || locked) return;
    const geometry = aspectSource;
    setNaturalPlotEdit(false);
    setDraft(prior => tightenFramePaper(prior,geometry));
    cancelDelete();
  }

  return <>
    {slot && value && savedSlot && slotExportHead && <FrameSlotDownload slot={slot} head={slotExportHead}
      frame={value} preview={previewRoot} appliedCard={readAppliedSlotCard} onNotice={setNotice}
      draft={!locked && !placement && !inspectingTable && slotExportHead.library === editor.libraryId &&
        slotExportHead.version === editor.revision ? validDraft : null} />}
    <div className={styles.aspectControls}>
      <label>成品比例
        <ChoiceSelect id={id + "-ratio"} aria-label="成品比例" value={draft.ratio} options={slot ? ratios.filter(option => option.value === slot) : ratios}
          onChange={next => { setDraft(prior => updateFrameField(prior, "ratio", next as FigureFrame["ratio"])); cancelDelete(); }} />
      </label>
      {readAspectInk && !draft.tableOnly && draft.ratio !== "auto" && <label>画幅切换方式
        <ChoiceSelect id={id + "-aspect-policy"} aria-label="画幅切换方式" value={draft.aspectInkWidth !== undefined ? "keep" : "flow"}
          options={[{ value: "flow", label: "自动重排" }, { value: "keep", label: "保留当前排版", disabled: aspectSource === undefined }]}
          onChange={mode => {
            setDraft(prior => {
              const next = { ...prior };
              if (mode === "keep" && aspectSource !== undefined) {
                next.aspectInkWidth = aspectSource.width;
                if (aspectSource.plotHeight !== undefined) next.aspectPlotHeight = aspectSource.plotHeight;
                else delete next.aspectPlotHeight;
              } else { delete next.aspectInkWidth; delete next.aspectPlotHeight; }
              return next;
            });
            cancelDelete();
          }} />
        <small>{draft.aspectInkWidth !== undefined ? `保留内容宽度（${draft.aspectInkWidth} px）${draft.aspectPlotHeight ? `与绘图区高度（${draft.aspectPlotHeight} px）` : ""}。长文字仍可换行，用留白适配画幅，不裁掉数据。` :
          aspectSource === undefined ? "先应用一个外框，才有可保留的排版。" : "内容按新画幅和可用空间自动排版。"}</small>
      </label>}
    </div>
    {readAspectInk && !draft.tableOnly && !slot && <div className={styles.actions}>
      <button type="button" disabled={!aspectSource || locked || draft.trimExtraPaper === true}
        onClick={tightenPaper}>裁掉多余留白</button>
      {draft.trimExtraPaper ? <small role="status">已预览紧边画布，纸张内边距仍保留 {draft.padding} px。取消可回到原比例。</small> :
        <small>保留纸张内边距与内容，把额外留白收紧为原始比例，先预览，再应用。</small>}
    </div>}
    {naturalPlotEligible && <div className={styles.actions}>
      {!showNaturalPlot ? <button type="button" disabled={locked || placement} onClick={() => setNaturalPlotEdit(true)}>
        调整绘图区尺寸
      </button> : <button type="button" disabled={locked || placement} onClick={() => {
        changePlotSize({}); setNaturalPlotEdit(false);
      }}>恢复自动绘图区尺寸</button>}
      <small>保留原始画布比例。改动只预览，应用后才保存。</small>
    </div>}
    {draft.tableOnly && <p className={styles.full} role="status">未启用外框。调整表格不会添加水印、边距或纸张比例，如需外框，请选择上方预设或调整下方纸张参数。</p>}
    {rankMeasures && renderPreview && <div className={styles.full}>
      <button type="button" data-testid="frame-freeze" aria-pressed={freezeFirst} onClick={() => toggle("freeze")}>冻结模型列</button>
      <small>仅用于编辑时对照数据，不保存到作品或图片。</small>
      <button type="button" data-testid="frame-resize" aria-pressed={resizeColumns} onClick={() => toggle("resize")}>拖列表头边缘</button>
      {resizeColumns && <small>拖边缘或按方向键调宽，双击适宽。先松手看草稿，再应用。表格其他区域仍可横滑。</small>}
    </div>}
    {canPlace && preview && <button type="button" data-testid="frame-placement" className={styles.placementMode} aria-pressed={placement}
      onClick={event => {
        const opener = event.currentTarget;
        toggle("placement");
        if (!placement && window.matchMedia("(max-width: 680px)").matches) {
          // The sticky Apply bar can hide almost all of the lower drop half.
          // Bring the opener and the drop well up together; keep native focus
          // on the button that entered the mode.
          requestAnimationFrame(() => {
            if (opener.isConnected && opener.getAttribute("aria-pressed") === "true") {
              opener.scrollIntoView({ block: "start", inline: "nearest" });
            }
          });
        }
      }}>移动画布元素</button>}
    {canReadShare && <div className={styles.shareOptions} data-export-exclude>
      <button type="button" data-testid="frame-share-preview" aria-pressed={showShare} aria-controls={id + "-preview"} onClick={event => {
        const section = event.currentTarget.parentElement;
        const scroller = section?.closest<HTMLElement>("." + styles.fields);
        setShareReading(!showShare);
        if (!showShare && section && scroller) {
          // Reveal the artwork inside the dialog without stealing keyboard
          // focus or scrolling the work behind the dialog.
          scroller.scrollTop += section.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
        }
      }}>
        按 390px 分享宽度预览
      </button>
      {showShare && <p>仅缩放预览，不改稿、不改变实际 PNG。窄屏按可用宽度显示。</p>}
      {showShare && shareReader?.denseVertical && <p className={styles.shareWarning}>
        这张纵向柱图的模型较多，小图里长名称可能读不清。可回到样式，把「柱图方向」改为横向，再用「裁掉多余留白」预览长图。
      </p>}
    </div>}
    {renderPreview && preview && <FigurePlacementGuides
      key={placement ? JSON.stringify(["position", selected, Boolean(draft.tableOnly)]) : "preview"}
      frame={preview} preview={previewRoot} enabled={canPlace && placement}
      scope={nativeMatrixTable || legendPlacement ? "all" : watermarkPlacement ? "paper" : "source"}
      disabled={locked || inspectingTable}
      place={(role, target) => setDraft(prior => prior[role] === target ? prior : { ...prior, [role]: target })}>
      <div ref={previewRoot} id={id + "-preview"} data-testid="frame-preview" tabIndex={0} role="region" aria-label="外框预览"
        className={styles.full + " " + styles.preview + (showShare ? " " + styles.shareReading : "")}>
        <FrameTableFreezePreview.Provider value={freezeFirst}>
          <FrameTableResizePreview.Provider value={resizeColumns && !locked ? resize : null}>
            <FrameTableFitPreview.Provider value={fit}>
              {showShare ? <ShareWidthSample authorWidth={aspectViewport}>
                {renderPreview(preview, false, aspectViewport)}
              </ShareWidthSample> : renderPreview(preview, placement || paperPreview, paperPreview ? aspectViewport : undefined,
                !!savedSlot && !inspectingTable, showNaturalPlot)}
            </FrameTableFitPreview.Provider>
          </FrameTableResizePreview.Provider>
        </FrameTableFreezePreview.Provider>
      </div>
    </FigurePlacementGuides>}
    {plotResize && preview && !draft.tableOnly && (draft.ratio !== "auto" || draft.trimExtraPaper || showNaturalPlot) &&
      <FigurePlotResize preview={previewRoot} value={{ width: draft.aspectInkWidth, height: draft.aspectPlotHeight }}
        disabled={locked || placement || showShare} change={changePlotSize} />}
  </>;
}
