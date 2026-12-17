import { authoredCanvasRect } from "../figure-canvas-viewport";
import { toSvg } from "html-to-image";
import { pngFrame, pngFramePixels } from "./png-frame";
import { getPngAspectSetting, parsePngAspect, pngCanvasPlacement, PNG_MAX_EDGE, type PngAspect } from "./png-aspect";

type PngQuality = 2 | 3 | 4;

export const pngQualityPreference = "wildbench.png-quality.v1";

export function parsePngQuality(value: string | null): PngQuality {
  if (value === "2") return 2;
  if (value === "4") return 4;
  return 3;
}

function selectedPngQuality(): PngQuality {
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

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("图片数据读取失败。"));
    reader.onerror = () => reject(new Error("图片数据读取失败。"));
    reader.readAsDataURL(blob);
  });
}

function coversText(unicodeRange: string, codePoints: readonly number[]): boolean {
  if (!unicodeRange) return true;
  return unicodeRange.split(",").some(range => {
    const [start, end = start] = range.trim().slice(2).split("-");
    const lower = Number.parseInt(start.replaceAll("?", "0"), 16);
    const upper = Number.parseInt(end.replaceAll("?", "F"), 16);
    return codePoints.some(point => point >= lower && point <= upper);
  });
}

async function embedChartFonts(card: HTMLElement): Promise<string> {
  const families = new Set<string>();
  const textNodes = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let text = textNodes.nextNode(); text; text = textNodes.nextNode()) {
    if (!text.textContent?.trim() || !text.parentElement) continue;
    for (const name of getComputedStyle(text.parentElement).fontFamily.split(",")) {
      families.add(name.replace(/["']/g, "").trim());
    }
  }
  const codePoints = [...new Set(Array.from(card.textContent ?? "", character => character.codePointAt(0)!))];
  const rules = Array.from(document.styleSheets).flatMap(sheet => {
    if (sheet.href && new URL(sheet.href).origin !== location.origin) return [];
    return Array.from(sheet.cssRules).filter((rule): rule is CSSFontFaceRule => {
      if (!(rule instanceof CSSFontFaceRule)) return false;
      const family = rule.style.getPropertyValue("font-family").replace(/["']/g, "");
      return families.has(family) && coversText(rule.style.getPropertyValue("unicode-range"), codePoints);
    });
  });

  // Embed only the subsets covering visible chart text, including SVG labels.
  const embedOne = async (rule: CSSFontFaceRule) => {
    const family = rule.style.getPropertyValue("font-family").replace(/["']/g, "");
    const source = rule.style.getPropertyValue("src");
    const woff2 = source.match(/url\(["']?([^"')]+\.woff2)["']?\)/i)?.[1];
    if (!woff2) throw new Error(`字体缺少 WOFF2 资源：${family}。`);
    const url = new URL(woff2, rule.parentStyleSheet?.href ?? document.baseURI);
    if (url.origin !== location.origin) throw new Error(`字体资源必须由本机应用提供：${url.href}。`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`字体读取失败：${url.href}（HTTP ${response.status}）。`);
    const data = await dataUrl(await response.blob());
    const embeddedSource = `url("${data}") format("woff2")`;
    // SVG images use the embedded URLs, which are not covered by document.fonts.ready.
    try {
      await new FontFace(family, embeddedSource).load();
    } catch (error) {
      throw new Error(`PNG 字体无法解码：${family}（${url.href}）。`, { cause: error });
    }
    return rule.cssText
      .replace(/\bsrc:\s*[^;}]+/i, `src: ${embeddedSource}`)
      .replace(/font-display:\s*[^;}]+/i, "font-display: block");
  };
  // Editing a title can introduce uncached CJK ranges mid-session. Keep
  // fetches and decoded font probes bounded in the mobile browser; preserve
  // the declaration order independent of completion order.
  const embedded: string[] = [];
  for (let i=0; i<rules.length; i+=4) embedded.push(...await Promise.all(rules.slice(i, i+4).map(embedOne)));
  return embedded.join("\n");
}

async function inlineImages(card: HTMLElement): Promise<void> {
  const images = Array.from(card.querySelectorAll("img, svg image"));
  const cache = new Map<string, Promise<string>>();
  await Promise.all(images.map(async image => {
    const url = image instanceof HTMLImageElement ? image.currentSrc || image.src : image.getAttribute("href") || image.getAttribute("xlink:href");
    if (!url) return;
    let pending = cache.get(url);
    if (!pending) {
      pending = (async () => {
        const source = url.startsWith("data:") ? "内嵌图片" : url;
        let embedded = url;
        if (!url.startsWith("data:")) {
          const response = await fetch(url);
          if (!response.ok) throw new Error(`图片读取失败：${source}（HTTP ${response.status}）。`);
          const blob = await response.blob();
          if (!blob.type.startsWith("image/")) throw new Error(`图片格式无效：${source}（${blob.type || "未知类型"}）。`);
          embedded = await dataUrl(blob);
        }
        const probe = new Image();
        probe.src = embedded;
        try {
          await probe.decode();
        } catch (error) {
          throw new Error(`图片无法解码：${source}。`, { cause: error });
        }
        return embedded;
      })();
      cache.set(url, pending);
    }
    const embedded = await pending;
    if (image instanceof HTMLImageElement) {
      // Do not repurpose a cloned <img> while its former URL may still be loading:
      // Firefox can reject decode() for the cancelled request even for a valid SVG.
      // Keep all presentation attributes, but start a single, embedded request.
      const replacement = new Image();
      for (const { name, value } of Array.from(image.attributes)) {
        if (name !== "src" && name !== "srcset" && name !== "loading") replacement.setAttribute(name, value);
      }
      replacement.loading = "eager";
      replacement.src = embedded;
      try {
        await replacement.decode();
      } catch (error) {
        throw new Error("图表中的内嵌图片解码失败，请核对图标。", { cause: error });
      }
      image.replaceWith(replacement);
    } else {
      image.setAttribute("href", embedded);
      image.removeAttribute("xlink:href");
    }
  }));
}

function prepareClone(card: HTMLElement): HTMLElement {
  const originalElements = [card, ...Array.from(card.querySelectorAll("*"))];
  const clone = card.cloneNode(true);
  if (!(clone instanceof HTMLElement)) throw new Error("无法复制图表卡片。");
  const framed = card.hasAttribute("data-figure-frame");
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
  clone.style.width = `${Math.ceil(authoredCanvasRect(card).width + extraWidth)}px`;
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

function nextFrame(): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = requestAnimationFrame(() => {
      clearTimeout(timeout);
      resolve();
    });
    const timeout = window.setTimeout(() => {
      cancelAnimationFrame(frame);
      reject(new Error("等待图表绘制超时。请保持当前页面可见后重试。"));
    }, 1500);
  });
}

async function stableCardSize(card: HTMLElement): Promise<{ width: number; height: number }> {
  let lastWidth = 0;
  let lastHeight = 0;
  for (let frame = 0; frame < 30; frame++) {
    await nextFrame();
    const bounds = authoredCanvasRect(card);
    const width = Math.ceil(Math.max(card.scrollWidth, bounds.width));
    const height = Math.ceil(Math.max(card.scrollHeight, bounds.height));
    if (bounds.width > 0 && bounds.height > 0 && width === lastWidth && height === lastHeight) {
      return { width, height };
    }
    lastWidth = width;
    lastHeight = height;
  }
  throw new Error("图表尺寸尚未稳定。请等待图表显示后重试。");
}

function requireFinalCard(card: HTMLElement): void {
  if (!card.isConnected) throw new Error("图表尚未挂载，无法导出。请等待图表显示后重试。");
  // A pointer gesture can still be held while a keyboard or second touch
  // activates export. Its floating mark and insertion point are not a revision.
  if (card.querySelector("[data-ranking-dragging]")) {
    throw new Error("请先完成拖动排序，再导出或复制图片。");
  }
}

// Only an explicitly marked Studio wrapper may delay a capture. Other
// exports still clone synchronously and do not wait for decorative motion.
function pendingPreviewWidth(card: HTMLElement): Promise<void> | undefined {
  const frame = card.parentElement;
  if (!frame?.hasAttribute("data-export-settle-width")) return;
  const resizing = () => frame.getAnimations().some(animation =>
    animation instanceof CSSTransition && animation.transitionProperty === "max-width" &&
    (animation.pending || animation.playState === "running"));
  if (!resizing()) return;
  const intended = frame.style.maxWidth;
  return (async () => {
    let previous: string | undefined;
    let stable = 0;
    for (let sample = 0; sample < 30; sample++) {
      await nextFrame();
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
  })();
}

function preparePaintClone(card: HTMLElement): HTMLElement {
  if (!window.matchMedia("(forced-colors: active)").matches) return prepareClone(card);
  // Read authored SVG paints, not the screen's accessibility palette. This is
  // synchronous and restored before the next paint; the live UI keeps its scheme.
  const property = "forced-color-adjust";
  const previous = card.style.getPropertyValue(property);
  const priority = card.style.getPropertyPriority(property);
  card.style.setProperty(property, "none");
  try {
    return prepareClone(card);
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
  if (!table) throw new Error("PNG 排版时丢失了组成明细，未导出。");
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;pointer-events:none";
  probe.style.width = `${wrapper.getBoundingClientRect().width}px`;
  const serialized = document.importNode(table, true);
  probe.appendChild(serialized);
  clone.parentElement?.appendChild(probe);
  try {
    const height = serialized.getBoundingClientRect().height;
    if (!(height > 0) || !Number.isFinite(height)) throw new Error("无法测量 PNG 中的组成明细。");
    const overflow = Math.ceil(height - wrapper.getBoundingClientRect().height);
    return { wrapper, overflow };
  } finally {
    probe.remove();
  }
}

async function renderCardBlob(card: HTMLElement, backgroundColor: string | undefined, ratio: PngQuality, aspect: PngAspect | null, prepare?: (clone: HTMLElement) => void): Promise<Blob> {
  requireFinalCard(card);
  const pendingWidth = pendingPreviewWidth(card);
  if (pendingWidth) await pendingWidth;
  // Freeze the settled card before embedding resources or waiting on the clone.
  const clone = preparePaintClone(card);
  prepare?.(clone);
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
    const resolvedBackground = frame ? cardBackground(clone) : backgroundColor ?? cardBackground(clone);
    const [, fontEmbedCSS] = await Promise.all([inlineImages(clone), embedChartFonts(clone)]);
    await document.fonts.ready;
    let { width, height } = await stableCardSize(clone);
    const placement = () => {
      const imageWidth = width * ratio, imageHeight = height * ratio;
      const fitted = pngCanvasPlacement(imageWidth, imageHeight, frame ? frame.aspect : aspect);
      const tooWideOrTall = fitted.width > PNG_MAX_EDGE || fitted.height > PNG_MAX_EDGE;
      const tooManyPixels = fitted.width * fitted.height > 64_000_000;
      if (tooWideOrTall || tooManyPixels) {
        const limit = tooWideOrTall && tooManyPixels ? "单边 12,000 像素和总计 6,400 万像素" :
          tooWideOrTall ? "单边 12,000 像素" : "总计 6,400 万像素";
        const nextStep = ratio > 2 ? "先将 PNG 导出分辨率改为标准 2×，不改变作品或名单。" : "";
        const start = ratio > 2 ? "若仍超限，请" : "请";
        const alternatives = frame
          ? start + "在“外框与画布”调整成品比例或纸张内边距，或减少显示的数据后重试。"
          : start + "改用原始比例或减少显示的数据后重试。";
        throw new Error(`${ratio}× 导出需要 ${fitted.width} × ${fitted.height} 像素，超出${limit}的上限。${nextStep}${alternatives}`);
      }
      return { ...fitted, imageWidth, imageHeight };
    };
    const encode = () => toSvg(clone, {
      backgroundColor: resolvedBackground, fontEmbedCSS, width, height,
      style: { position: "static", margin: "0" },
    });
    let fitted = placement(), svg = await encode();
    let need = serializedDetailOverflow(clone, svg);
    for (let pass = 0; need && need.overflow > 0 && pass < 2; pass++) {
      const { wrapper, overflow } = need;
      wrapper.style.height = `${Math.ceil(wrapper.getBoundingClientRect().height) + overflow + 1}px`;
      wrapper.style.maxHeight = "none";
      ({ width, height } = await stableCardSize(clone));
      fitted = placement();
      svg = await encode();
      need = serializedDetailOverflow(clone, svg);
    }
    if (need && need.overflow > 0) throw new Error("组成明细没有完整排入 PNG，未导出。请使用原始比例后重试。");
    const { width: pixelWidth, height: pixelHeight, x, y, imageWidth, imageHeight } = fitted;
    const image = new Image();
    image.src = svg;
    await image.decode();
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
          context.fill();
        }
        if (border || radius) {
          context.beginPath();
          context.roundRect(border, border, pixelWidth - 2 * border, pixelHeight - 2 * border, innerRadius);
          context.clip();
        }
      }
      context.fillStyle = resolvedBackground;
      context.fillRect(0, 0, pixelWidth, pixelHeight);
      context.drawImage(image, x, y, imageWidth, imageHeight);
      return await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(blob => {
          if (blob) resolve(blob);
          else reject(new Error(`浏览器未能生成 ${pixelWidth} × ${pixelHeight} 的 PNG 数据。`));
        }, "image/png");
      });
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

/** Export a chart card after expanding scroll regions and embedding its images. */
/** Export-only projection of a chart card, without changing the live card. */
export function renderPagedChartPng(card: HTMLElement, backgroundColor: string | undefined, prepare: (clone: HTMLElement) => void) {
  return renderCardBlob(card, backgroundColor, selectedPngQuality(), null, prepare);
}

export async function exportChartPng(
  card: HTMLElement,
  fileName: string,
  backgroundColor?: string,
  verify?: () => Promise<void>,
): Promise<void> {
  try {
    const blob = await renderCardBlob(card, backgroundColor, selectedPngQuality(), parsePngAspect(getPngAspectSetting()));
    if (verify) await verify();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName.toLowerCase().endsWith(".png") ? fileName : `${fileName}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    throw new Error(`图表 PNG 导出失败：${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/** Copy a chart card PNG directly to the system clipboard. */
export async function copyChartPng(
  card: HTMLElement,
  backgroundColor?: string,
  verify?: () => Promise<void>,
): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.clipboard || typeof ClipboardItem === "undefined") {
    throw new Error("当前浏览器不支持直接复制图片到剪贴板，请改用「导出 PNG」。");
  }
  try {
    // Reject an active drag before giving the OS clipboard an image promise.
    requireFinalCard(card);
    const rendered = renderCardBlob(card, backgroundColor, selectedPngQuality(), parsePngAspect(getPngAspectSetting()));
    const blob = verify ? rendered.then(async data => { await verify(); return data; }) : rendered;
    const write = navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    await Promise.all([blob, write]);
  } catch (error) {
    throw new Error(`复制图片失败：${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}


