import { Check, ClipboardCopy, ImageDown, Printer } from "lucide-react";
import type { ReactNode } from "react";
import type { ChartAppearance } from "../../../shared/charts/chart-document";
import { chartDefinitions } from "../../../shared/charts/chart-definitions";
import { paints } from "../../../shared/figure-style";
import { preventRepeatedBoardAction } from "../board-action";
import builderStyles from "../builder.module.css";
import { CompactTools } from "../compact-tools";
import type { chartDrawing } from "./chart-library-artwork";
import { ChartThemeOptions } from "./chart-theme-options";
import type { useChartImage } from "./use-chart-image";
import styles from "./library.module.css";

type Image = ReturnType<typeof useChartImage>;

export function galleryImageActions(image: Image, disabled: boolean) {
  return {
    disabled, "aria-disabled": image.exporting || undefined, onKeyDown: preventRepeatedBoardAction,
  };
}

export function GalleryAppearance({ drawing, locked, disabled, themeBlocked, pendingEdit, setTheme, update }: {
  drawing: ReturnType<typeof chartDrawing>; locked: boolean; disabled: boolean; themeBlocked: boolean; pendingEdit: boolean;
  setTheme: (theme: ChartAppearance["theme"]) => void; update: (patch: Partial<ChartAppearance>) => void;
}) {
  const { appearance, spec, whole, customSkin, customMarks, position, customPalette, byMeasure } = drawing;
  const { theme: cardTheme, paletteMode, figureStyle } = appearance;
  const frame = figureStyle?.frame;
  const paletteAvailable = chartDefinitions[spec.kind].palette && !(figureStyle && byMeasure);
  const customThemeHint = frame && frame.background !== "auto" ? "已指定画布底色，恢复自动底色后可修改图卡皮肤。"
    : customMarks || customSkin ? "已使用自定样式，可在图表样式中恢复默认。" : undefined;
  return <div className={styles.toolGroup} role="group" aria-label="图卡外观" inert={locked}>
    <select id="library-theme-select" title={customThemeHint} disabled={disabled || customSkin || themeBlocked}
      aria-label="图卡皮肤" className={builderStyles.toolSelect} value={customSkin ? "custom" : cardTheme}
      onChange={event => setTheme(event.target.value as ChartAppearance["theme"])}>
      <ChartThemeOptions custom={customSkin} />
    </select>
    <select id="library-palette-select" aria-label="模型配色" className={builderStyles.toolSelect} value={customMarks ? "custom" : paletteAvailable ? paletteMode : "provider"}
      title={customThemeHint} disabled={disabled || customMarks || pendingEdit || !paletteAvailable}
      onChange={event => update({ paletteMode: event.target.value === "distinct" ? "distinct" : "provider" })}>
      {customMarks && <option value="custom">配色：{customPalette}</option>}
      <option value="provider">{paletteAvailable ? "配色：按厂商色" : byMeasure ? "配色：按基准" : "配色：图型默认"}</option>
      <option value="distinct">配色：高区分度多彩</option>
    </select>
    {(spec.kind === "column" || spec.kind === "category") && <select id="library-label-pos-select" title={customThemeHint} disabled={disabled || paints(whole, "labelPosition") || pendingEdit} aria-label="柱值位置" className={builderStyles.toolSelect} value={position}
      onChange={event => update({ labelPosition: event.target.value as ChartAppearance["labelPosition"] })}>
      <option value="auto">柱值：自动</option>
      <option value="top">柱值：全部柱顶</option>
      <option value="inside">柱值：全部柱内</option>
    </select>}
  </div>;
}

type Props = {
  image: Image;
  imageDisabled: boolean;
  locked: boolean;
  editorDirty: boolean;
  wait?: string;
  pngLabel: string;
  native: boolean;
  edits: ReactNode;
  creation: ReactNode;
  appearance: ReactNode;
  preflight: ReactNode;
  children: ReactNode;
};

export function GalleryToolbar({ image, imageDisabled, locked, editorDirty, wait, pngLabel, native,
    edits, creation, appearance, preflight, children }: Props) {
  const { pendingAction, copiedPng, styleDraft, cardImageError } = image;
  const download = pendingAction === "download";
  const copy = pendingAction === "copy";
  const transparent = pendingAction === "transparent";
  const imageState = galleryImageActions(image, imageDisabled);
  const copyLabel = copiedPng ? "已复制" : styleDraft ? "复制待核稿图片" : editorDirty ? "复制已应用图片" : "复制图片";
  const transparentLabel = styleDraft ? "透明待核稿 PNG" : editorDirty ? "透明已应用 PNG" : "透明 PNG";

  return <div className={styles.frameTools} data-export-exclude="true">
    <div className={styles.editGroup} role="group" aria-label="编辑图表">{edits}</div>
    <div className={styles.imageGroup} role="group" aria-label="图片" inert={locked}>
      <button id="library-card-png" type="button" className={builderStyles.presetApplyBtn}
        {...imageState} aria-busy={download || undefined} onClick={image.saveCardPng}>
        <ImageDown size={14} /> {download ? "导出中…" : pngLabel}
      </button>
      <button id="library-copy-png" type="button" className={builderStyles.iconBtn}
        {...imageState} aria-busy={copy || undefined} onClick={image.handleCopyPng}>
        {copiedPng ? <Check size={14} /> : <ClipboardCopy size={14} />} {copy ? "复制中…" : wait ?? copyLabel}
      </button>
    </div>
    <CompactTools id="library-chart-tools" label="更多工具">
      <div className={styles.moreTools}>
        <div className={styles.toolGroup} role="group" aria-label="创建与副本">{creation}</div>
        {appearance}
        <div className={styles.toolGroup} role="group" aria-label="导出选项">
          {preflight}
          <button inert={locked} id="library-transparent-png" type="button" className={builderStyles.iconBtn}
            {...imageState} aria-busy={transparent || undefined} onClick={image.saveTransparentPng}>
            <ImageDown size={14} /> {transparent ? "导出中…" : transparentLabel}
          </button>
          {native && <>
            <button inert={locked} id="library-native-svg" type="button" className={builderStyles.iconBtn}
              {...imageState} aria-busy={pendingAction === "svg" || undefined} onClick={image.saveNativeSvg}
              title="使用原始观测和单位，按独立的矢量版式导出。">
              <ImageDown size={14} /> {pendingAction === "svg" ? "导出中…" : "原生 SVG 数据版"}
            </button>
            <button inert={locked} id="library-native-pdf" type="button" className={builderStyles.iconBtn}
              {...imageState} aria-busy={pendingAction === "pdf" || undefined} onClick={image.saveNativePdf}>
              <Printer size={14} /> {pendingAction === "pdf" ? "准备中…" : "打印 / 另存 PDF"}
            </button>
          </>}
        </div>
      </div>
    </CompactTools>
    {children}
    {cardImageError && <div id="library-card-image-error" className={styles.cardImageError} role="alert">{cardImageError}</div>}
  </div>;
}
