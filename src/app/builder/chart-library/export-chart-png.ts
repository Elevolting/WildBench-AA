import { downloadBlob } from "../download-blob";
import type { DeliveredCopy } from "../previous-png-copy";
import { hasSettledQuarterInk } from "./quarter-axis-proof";
import { nextFrame, stableCardSize, hasNativeData, confirmedOversize } from "./png-capture-layout";
import { pngCaptureSteps, verifiedPngBytes, type PngCaptureGuard } from "./png-capture-step";
import { decodePngImage, embedChartFonts, inlineImages } from "./png-capture-assets";
import { authoredCanvasRect } from "../canvas-geometry";
import { toSvg } from "html-to-image";
import { pngFrame, pngFramePixels } from "./png-frame";
import { getPngAspectSetting, parsePngAspect, pngRasterPlacement, pngRasterLimit, PngRasterLimitError, type PngAspect } from "./png-aspect";

type PngQuality = 2 | 3 | 4;
export type PngPaper = "authored" | "transparent";
export type PinnedPngSettings = Readonly<{ratio:PngQuality;aspect:Readonly<PngAspect>|null}>;

export type ChartPngProjection = (settings: PinnedPngSettings, paper: PngPaper, signal: AbortSignal) => Promise<Blob>;
type ChartPngGuard = PngCaptureGuard & { projection?: ChartPngProjection };

export const pngQualityPreference = "wildbench.png-quality.v1";

export function parsePngQuality(value: string | null): PngQuality {
  if (value === "2") return 2;
  if (value === "4") return 4;
  return 3;
}

export function selectedPngQuality(): PngQuality {
  return parsePngQuality(document.documentElement.dataset.pngQuality ?? null);
}

interface ScrollSize {
  width: number;
  height: number;
  horizontal: boolean;
  vertical: boolean;
}

function measureScroll(element: Element): ScrollSize {
  if (!(element instanceof HTMLElement)) return { width: 0, height: 0, horizontal: false, vertical: false };
  const style = getComputedStyle(element);
  const horizontal = /auto|scroll/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
  const vertical = /auto|scroll/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
  return { width: element.scrollWidth, height: element.scrollHeight, horizontal, vertical };
}

function prepareClone(card: HTMLElement, imageSources: WeakMap<Element,string>): HTMLElement {
  const originalElements = [card, ...Array.from(card.querySelectorAll("*"))];
  // Template contents are inert: do not start duplicate URL downloads merely
  // by cloning a live <picture>/<img> before the capture owns an AbortSignal.
  const clone = document.createElement("template").content.ownerDocument.importNode(card, true);
  if (!(clone instanceof HTMLElement)) throw new Error("无法复制图表卡片。");
  const framed = card.hasAttribute("data-figure-frame");
  // A plain rank table reflows in the editor. Capture its intrinsic table
  // width and paper insets, without inheriting the current scrollport.
  const rankTable = !framed && card.dataset.chartKind === "matrix"
    ? card.querySelector<HTMLElement>("table[data-rank-table]") : null;
  const tableRail = rankTable?.parentElement;
  const clonedElements = [clone, ...Array.from(clone.querySelectorAll("*"))];
  let extraWidth = 0;
  originalElements.forEach((element, index) => {
    const excluded = element.closest('[data-export-exclude="true"], .recharts-tooltip-wrapper');
    const control = framed ? element.closest('[data-frame-control="true"]') : null;
    // A chart may be rendered inside an excluded inspector. Only exclude
    // controls that belong to the explicitly captured artwork.
    if (excluded && card.contains(excluded) || control && card.contains(control)) return;
    const size = measureScroll(element);
    const copy = clonedElements[index];
    if (element instanceof HTMLImageElement && copy instanceof HTMLImageElement) {
      const url=element.currentSrc || element.getAttribute("src");
      if(url)imageSources.set(copy, new URL(url, element.baseURI).href);
      copy.removeAttribute("src");copy.removeAttribute("srcset");
    } else if(element.matches("svg image") && copy) {
      const url=element.getAttribute("href") || element.getAttribute("xlink:href");
      if(url)imageSources.set(copy, new URL(url, element.baseURI).href);
      copy.removeAttribute("href");copy.removeAttributeNS("http://www.w3.org/1999/xlink","href");
    } else if(element.matches("picture > source") && copy) {
      copy.removeAttribute("srcset");copy.removeAttribute("src");
    }
    if (element instanceof HTMLSelectElement && copy instanceof HTMLSelectElement &&
        (framed || element.dataset.exportSelectedLabel === "true")) {
      // cloneNode resets live selection. Preserve active metric labels as
      // text, not GTK/Windows widgets or the first (possibly stale) option.
      const label = document.createElement("span");
      label.textContent = Array.from(element.selectedOptions, option => option.label).join("、");
      label.style.overflowWrap = "anywhere";
      copy.replaceWith(label);
      return;
    }
    // html-to-image deep-clones SVG trees without copying descendant CSS.
    if (element.closest("svg") && (copy instanceof SVGElement || copy instanceof HTMLElement)) {
      const computed = getComputedStyle(element);
      const layoutProperties = element.closest("foreignObject") ? ["width", "height", "box-sizing", "overflow", "white-space", "border-radius", "flex-shrink", "line-height"] : [];
      for (const name of [...layoutProperties, "color", "fill", "stroke", "stroke-width", "opacity", "font", "font-variant-numeric", "paint-order", "background-color", "display", "align-items", "justify-content", "gap"]) {
        const value = computed.getPropertyValue(name);
        if (value && !value.includes("url(")) copy.style.setProperty(name, value);
      }
    }
    if (!(element instanceof HTMLElement) || !(copy instanceof HTMLElement)) return;
    if (element === tableRail) {
      copy.style.overflow = "visible";
      return;
    }
    if (size.horizontal) {
      extraWidth = Math.max(extraWidth, size.width - element.clientWidth);
      copy.style.width = `${size.width}px`;
      copy.style.maxWidth = "none";
      copy.style.overflowX = "visible";
    }
    if (size.vertical) {
      copy.style.maxHeight = "none";
      copy.style.height = `${size.height}px`;
      copy.style.overflowY = "visible";
    }
  });
  clone.style.position = "static";
  const captureWidth = tableRail
    ? Number(tableRail.dataset.framePlotMinWidth) + card.offsetWidth - tableRail.clientWidth
    : authoredCanvasRect(card).width + extraWidth;
  clone.style.width = `${Math.ceil(captureWidth)}px`;
  clone.style.maxWidth = "none";
  clone.style.height = "auto";
  clone.style.margin = "0";
  clone.querySelectorAll('[data-export-exclude="true"], .recharts-tooltip-wrapper').forEach((node) => node.remove());
  if (framed) {
    // Never leave a second border around the unpadded art. Preserve its box
    // dimensions; the real edge is painted once, around the final bitmap.
    Object.assign(clone.style, {
      borderColor: "transparent", borderRadius: "0", maxInlineSize: "none",
      overflow: "visible", minHeight: "max-content",
    });
    clone.querySelectorAll('[data-frame-control="true"]').forEach(node => node.remove());
    for (const role of ["title", "subtitle", "watermark", "legend", "source"]) {
      if (clone.getAttribute("data-frame-" + role) === "hidden") {
        clone.querySelectorAll('[data-frame-role="' + role + '"]').forEach(node => node.remove());
      }
    }
    clone.querySelectorAll<HTMLButtonElement>('[aria-label="系列高亮"] button').forEach(button => {
      button.style.background = "transparent";
      button.style.borderColor = "transparent";
      // Export can start inside a temporarily disabled editor fieldset.
      // Its resting labels are artwork, not dimmed busy controls.
      button.style.opacity = "1";
    });
  }
  // Rank-table headers keep their visible label, alignment and selected
  // accent, but not Live UI button chrome in the downloaded bitmap.
  clone.querySelectorAll<HTMLButtonElement>('table button[data-testid^="matrix-metric-"]').forEach(button => {
    Object.assign(button.style, { background: "transparent", borderColor: "transparent", boxShadow: "none", outline: "none", opacity: "1" });
  });
  clone.querySelectorAll("button").forEach((button) => {
    if (!button.closest('[aria-label="系列高亮"], table')) button.remove();
  });
  return clone;
}

function cardBackground(card: HTMLElement): string {
  for (let node: HTMLElement | null = card; node; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor;
    if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") return color;
  }
  return "#ffffff";
}

function requireFinalCard(card: HTMLElement): void {
  if (!card.isConnected) throw new Error("图表尚未挂载，无法导出。请等待图表显示后重试。");
  // A pointer gesture can still be held while a keyboard or second touch
  // activates export. Its floating mark and insertion point are not a revision.
  if (card.querySelector("[data-ranking-dragging]")) {
    throw new Error("请先完成拖动排序，再导出或复制图片。");
  }
}

// A responsive SVG can mount after its paper has reached the final width.
// A zero score still has a mark. Missing observations were removed by the plot.
function columnsReady(card: HTMLElement) {
  return Array.from(card.querySelectorAll<HTMLElement>("[data-expected-columns]")).every(plot =>
    plot.querySelectorAll("[data-model-column]").length === Number(plot.dataset.expectedColumns));
}

// Only an explicitly marked Studio wrapper may delay a capture. Other
// exports still clone synchronously and do not wait for decorative motion.
function pendingPreviewWidth(card: HTMLElement): ((signal: AbortSignal) => Promise<void>) | undefined {
  const frame = card.parentElement;
  if (!frame?.hasAttribute("data-export-settle-width")) return;
  const resizing = () => frame.getAnimations().some(animation =>
    animation instanceof CSSTransition && animation.transitionProperty === "max-width" &&
    (animation.pending || animation.playState === "running"));
  if (!resizing()) return;
  const intended = frame.style.maxWidth;
  return async signal => {
    let previous: string | undefined;
    let stable = 0;
    for (let sample = 0; sample < 30; sample++) {
      await nextFrame(signal);
      requireFinalCard(card);
      if (card.parentElement !== frame || frame.style.maxWidth !== intended) {
        throw new Error("预览宽度已变化，请确认后重新导出或复制图片。");
      }
      if (resizing()) {
        previous = undefined;
        stable = 0;
        continue;
      }
      // ResizeObserver charts may still be laying out the previous frame
      // when the wrapper reaches its final CSS width. Check the painted
      // view box over two additional frames before freezing the live SVG.
      const geometry = [frame.getBoundingClientRect().width, ...Array
        .from(card.querySelectorAll("svg.recharts-surface"), svg => svg.getAttribute("viewBox"))].join("|");
      stable = previous === geometry ? stable + 1 : 0;
      if (stable >= 2) return;
      previous = geometry;
    }
    throw new Error("预览宽度尚未稳定，请等待显示后重试。");
  };
}

function preparePaintClone(card: HTMLElement, sources: WeakMap<Element,string>): HTMLElement {
  if (!window.matchMedia("(forced-colors: active)").matches) return prepareClone(card, sources);
  // Read authored SVG paints, not the screen's accessibility palette. This is
  // synchronous and restored before the next paint; the live UI keeps its scheme.
  const property = "forced-color-adjust";
  const previous = card.style.getPropertyValue(property);
  const priority = card.style.getPropertyPriority(property);
  card.style.setProperty(property, "none");
  try {
    return prepareClone(card, sources);
  } finally {
    if (previous) card.style.setProperty(property, previous, priority);
    else card.style.removeProperty(property);
  }
}

/** A serialized HTML table can reflow after computed styles are copied into
 * SVG, even though its live clone is settled. Measure the actual serialized
 * table, not the browser's previous scrollHeight. Only authored detail tables
 * opt in; this never touches the original interactive chart. */
function serializedDetailOverflow(clone: HTMLElement, svg: string) {
  const selector = "table[data-png-measure-table]";
  const wrapper = clone.querySelector(selector)?.parentElement;
  if (!wrapper) return undefined;
  const separator = svg.indexOf(",");
  if (separator < 0 || !svg.startsWith("data:image/svg+xml")) throw new Error("无法校验 PNG 中的组成明细。");
  const parsed = new DOMParser().parseFromString(decodeURIComponent(svg.slice(separator + 1)), "image/svg+xml");
  const table = parsed.querySelector(selector);
  if (!(table instanceof HTMLTableElement)) throw new Error("PNG 排版时丢失了组成明细，未导出。");
  // The capture stage remains inside the zoomed viewport. A CSS height must
  // always use paper coordinates, including the serialized table probe.
  const box = authoredCanvasRect(wrapper);
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;pointer-events:none";
  probe.style.width = `${box.width}px`;
  const serialized = document.importNode(table, true);
  probe.appendChild(serialized);
  clone.parentElement?.appendChild(probe);
  try {
    const { height } = authoredCanvasRect(serialized);
    if (!(height > 0) || !Number.isFinite(height)) throw new Error("无法测量 PNG 中的组成明细。");
    if (height > box.height) return { wrapper, requiredHeight: Math.ceil(height) + 1 };
  } finally {
    probe.remove();
  }
}

async function renderCardBlob(card: HTMLElement, backgroundColor: string | undefined, ratio: PngQuality, aspect: PngAspect | null, prepare?: (clone: HTMLElement) => void, paper: PngPaper = "authored", parentSignal?: AbortSignal): Promise<Blob> {
  parentSignal?.throwIfAborted();
  const step=pngCaptureSteps(parentSignal);
  requireFinalCard(card);
  const pendingWidth = pendingPreviewWidth(card);
  if (pendingWidth) await step("预览布局", 45_000, pendingWidth);
  if (!columnsReady(card)) {
    await step("柱图绘制", 5000, async signal => {
      while (!columnsReady(card)) {
        await nextFrame(signal);
        requireFinalCard(card);
      }
    }, "柱图尚未画完，已停止导出。请保持页面可见并核对图表后重试。");
  }
  // A fitted quarter must be checked at the actual capture width, after any preview transition.
  if(card.dataset?.chartKind==="quarter" && !hasSettledQuarterInk(card))throw new Error("季度图刻度尚未完成排版。请使图表保持可见，待刻度稳定后再导出或复制。");
  // Freeze the settled card before embedding resources or waiting on the clone.
  const imageSources = new WeakMap<Element,string>();
  const clone = preparePaintClone(card, imageSources);
  prepare?.(clone);
  // Clear only the root paper in this export projection. The authored palette,
  // text and intentionally opaque marks (including white ones) stay unchanged.
  const transparent = paper === "transparent";
  if (transparent) clone.style.setProperty("background", "transparent", "important");
  const parent = card.parentElement;
  if (!parent) throw new Error("找不到图表容器，无法导出。");
  const staging = document.createElement("div");
  staging.style.cssText = "position:fixed;left:-100000px;top:0;pointer-events:none;forced-color-adjust:none";
  staging.dataset.pngCapture = "";
  staging.setAttribute("aria-hidden", "true");
  staging.appendChild(clone);
  parent.appendChild(staging);
  try {
    const frame = pngFrame(clone.dataset);
    const resolvedBackground = transparent ? "transparent" : frame ? cardBackground(clone) : backgroundColor ?? cardBackground(clone);
    const nativeData = hasNativeData(clone);
    const effectiveAspect = frame ? frame.aspect : aspect;
    const placement = (width:number, height:number) => {
      const fitted = pngRasterPlacement(width, height, ratio, effectiveAspect);
      const limit = pngRasterLimit(fitted);
      if (limit) throw new PngRasterLimitError(ratio,fitted,limit,Boolean(frame),effectiveAspect,nativeData);
      return fitted;
    };
    if (nativeData) {
      const early = await confirmedOversize(clone, ratio, effectiveAspect, step, parentSignal);
      if (early) placement(early.width, early.height);
    }
    const [, fontEmbedCSS] = await step("图片与字体准备", 90_000, signal => Promise.all([inlineImages(clone, imageSources, signal), embedChartFonts(clone, signal)]));
    // The page owns this FontFaceSet, so stop waiting but never cancel unrelated page fonts.
    await step("页面字体排版", 30_000, () => document.fonts.ready);
    const measure = () => step("成图排版", 45_000, signal => stableCardSize(clone, signal));
    let { width, height } = await measure();
    const encode = () => step("矢量排版", 75_000, signal => toSvg(clone, {
      fetchRequestInit: { signal }, backgroundColor: resolvedBackground, fontEmbedCSS, width, height,
      style: { position: "static", margin: "0" },
    }));
    let fitted = placement(width,height), svg = await encode();
    let need = serializedDetailOverflow(clone, svg);
    for (let pass = 0; need && pass < 2; pass++) {
      const { wrapper, requiredHeight } = need;
      wrapper.style.height = `${requiredHeight}px`;
      wrapper.style.maxHeight = "none";
      ({ width, height } = await measure());
      fitted = placement(width,height);
      svg = await encode();
      need = serializedDetailOverflow(clone, svg);
    }
    if (need) throw new Error("组成明细没有完整排入 PNG，未导出。请使用原始比例后重试。");
    const { width: pixelWidth, height: pixelHeight, x, y, imageWidth, imageHeight } = fitted;
    const image = new Image();
    image.src = svg;
    await step("像素解码", 60_000, signal => decodePngImage(image, signal));
    const canvas = document.createElement("canvas");
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    try {
      const context = canvas.getContext("2d");
      if (!context) throw new Error(`浏览器无法创建 ${pixelWidth} × ${pixelHeight} 的 PNG 画布。`);
      if (frame) {
        const { border, radius, innerRadius } = pngFramePixels(frame, ratio, pixelWidth, pixelHeight);
        // Match CSS border-box radii. A centered stroke would lose half of
        // the border, and outlining before aspect fitting would frame the plot
        // instead of the whole sheet. Only authored rounded corners are clear.
        if (border) {
          context.beginPath();
          context.roundRect(0, 0, pixelWidth, pixelHeight, radius);
          context.fillStyle = frame.color;
          if (transparent) {
            // Draw only the frame ring. Filling the outer sheet first would
            // leak border color through the transparent paper inside.
            context.roundRect(border, border, pixelWidth - 2 * border, pixelHeight - 2 * border, innerRadius);
            context.fill("evenodd");
          } else context.fill();
        }
        if (border || radius) {
          context.beginPath();
          context.roundRect(border, border, pixelWidth - 2 * border, pixelHeight - 2 * border, innerRadius);
          context.clip();
        }
      }
      if (!transparent) {
        context.fillStyle = resolvedBackground;
        context.fillRect(0, 0, pixelWidth, pixelHeight);
      }
      context.drawImage(image, x, y, imageWidth, imageHeight);
      return await step("位图编码", 60_000, () => new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(blob => {
          if (blob) resolve(blob);
          else reject(new Error(`浏览器未能生成 ${pixelWidth} × ${pixelHeight} 的 PNG 数据。`));
        }, "image/png");
      }));
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    staging.remove();
  }
}

/** Queue callers own the blob, download policy and cancellation checks. */
export function publicationPngBlob(card: HTMLElement) {
  return renderCardBlob(card, "#ffffff", 2, null);
}

/** Export-only projection of a chart card, without changing the live card. */
export function renderPagedChartPng(card: HTMLElement, backgroundColor: string | undefined, quality: PngQuality,
    prepare: (clone: HTMLElement) => void) {
  return renderCardBlob(card, backgroundColor, quality, null, prepare);
}

/** A batch owns these two values from the explicit freeze action. Read the
 * preferences together, synchronously; storage events cannot mix two turns. */
export function capturePngSettings():PinnedPngSettings {
  const ratio=selectedPngQuality(),aspect=parsePngAspect(getPngAspectSetting());
  return Object.freeze({ratio,aspect:aspect?Object.freeze(aspect):null});
}

/** Shares the real renderer. Its existing authored-frame priority is unchanged. */
export function previewPinnedChartPng(card: HTMLElement, backgroundColor: string | undefined, paper: PngPaper,
    settings: PinnedPngSettings, signal?: AbortSignal, projection?: ChartPngProjection): Promise<Blob> {
  if (projection) {
    requireFinalCard(card);
    if (!signal) throw new Error("图表纸面缺少取消信号。");
    return projection(settings, paper, signal);
  }
  return renderCardBlob(card,backgroundColor,settings.ratio,settings.aspect,undefined,paper,signal);
}

/** A single preview/download always reads the current preferences. */
export function previewChartPng(card: HTMLElement, backgroundColor?: string, paper: PngPaper = "authored", signal?: AbortSignal) {
  return previewPinnedChartPng(card,backgroundColor,paper,capturePngSettings(),signal);
}

export async function exportChartPng(
  card: HTMLElement,
  fileName: string,
  backgroundColor?: string,
  verify?: (signal?: AbortSignal) => Promise<void>,
  paper: PngPaper = "authored",
  guard?: ChartPngGuard,
): Promise<void> {
  try {
    const settings = capturePngSettings();
    const blob = await verifiedPngBytes(signal =>
      previewPinnedChartPng(card, backgroundColor, paper, settings, signal, guard?.projection), verify, guard);
    guard?.signal.throwIfAborted();
    downloadBlob(blob, fileName.toLowerCase().endsWith(".png") ? fileName : `${fileName}.png`);
  } catch (error) {
    throw new Error(`图表 PNG 导出失败：${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/** Copy a chart card PNG directly to the system clipboard. */
export async function copyChartPng(
  card: HTMLElement,
  backgroundColor?: string,
  verify?: (signal?: AbortSignal) => Promise<void>,
  guard?: ChartPngGuard,
  observed?: (outcome:DeliveredCopy)=>void,
): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.clipboard || typeof ClipboardItem === "undefined") {
    throw new Error("当前浏览器不支持直接复制图片到剪贴板，请改用「导出 PNG」。");
  }
  const receiptUnknown = new Error("复制结果未确认：系统未返回剪贴板回执。请先在草稿中粘贴核对，不要重复复制。");
  let bytesReady=false;
  const receipt:{state:"pending"|"accepted"|"refused"; reason?:unknown}={state:"pending"};
  const attempt = new AbortController(), fromView = () => attempt.abort(guard?.signal.reason);
  guard?.signal.addEventListener("abort", fromView, {once:true});
  try {
    guard?.signal.throwIfAborted();
    // Keep write in the original activation. Denial aborts the pending render;
    // an OS receipt after verified bytes are supplied cannot be retracted.
    requireFinalCard(card);
    const settings = capturePngSettings();
    const blob = verifiedPngBytes(signal =>
      previewPinnedChartPng(card, backgroundColor, "authored", settings, signal, guard?.projection), verify,
      { signal: attempt.signal, before: guard?.before });
    void blob.catch(() => {}); // write or ClipboardItem construction can throw synchronously.
    const write = navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]).then(
      () => {receipt.state="accepted";return true as const;},
      error => {receipt.state="refused";receipt.reason=error;attempt.abort(error);return false as const;});
    await blob;bytesReady=true;
    const ok=await pngCaptureSteps(attempt.signal)("剪贴板回执", 30_000, () => write, receiptUnknown);
    if(!ok)throw attempt.signal.reason;
  } catch (error) {
    if(error===receiptUnknown && receipt.state==="pending")throw error;
    let reason=error;
    // Once the promise supplied to ClipboardItem has resolved, changing views
    // cannot retract those bytes. A known OS decision still wins.
    if(bytesReady && (error===receiptUnknown || guard?.signal.aborted)){
      if(receipt.state==="accepted")return;
      if(receipt.state==="pending")throw new Error("复制结果未确认：图片数据已就绪，页面切换或取消时系统尚未返回回执。请先在草稿中粘贴核对，不要重复复制。",{cause:error});
      reason=receipt.reason;
    }
    throw new Error(`复制图片失败：${reason instanceof Error ? reason.message : String(reason)}`, { cause: reason });
  } finally {
    guard?.signal.removeEventListener("abort",fromView);
    if(!attempt.signal.aborted)attempt.abort();
    // Only once, after verified bytes were supplied; never inspect the clipboard or repeat write.
    if(bytesReady)observed?.(receipt.state==="pending"?"unknown":receipt.state);
  }
}


