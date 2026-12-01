import { toBlob } from "html-to-image";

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
  const families = new Set(["Inter Variable", "Newsreader Variable", "Noto Sans SC"]);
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
  const embedded = await Promise.all(rules.map(async rule => {
    const source = rule.style.getPropertyValue("src");
    const woff2 = source.match(/url\(["']?([^"')]+\.woff2)["']?\)/i)?.[1];
    if (!woff2) throw new Error(`字体缺少 WOFF2 资源：${rule.style.getPropertyValue("font-family")}。`);
    const url = new URL(woff2, rule.parentStyleSheet?.href ?? document.baseURI);
    if (url.origin !== location.origin) throw new Error(`字体资源必须由本机应用提供：${url.href}。`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`字体读取失败：${url.href}（HTTP ${response.status}）。`);
    const css = rule.cssText;
    const data = await dataUrl(await response.blob());
    return css.replace(/\bsrc:\s*[^;}]+/i, `src: url("${data}") format("woff2")`);
  }));
  return embedded.join("\n");
}

async function inlineImages(card: HTMLElement): Promise<void> {
  const images = Array.from(card.querySelectorAll("img, svg image"));
  const cache = new Map<string, Promise<string>>();
  for (const image of images) {
    const url = image instanceof HTMLImageElement ? image.currentSrc || image.src : image.getAttribute("href") || image.getAttribute("xlink:href");
    if (!url || url.startsWith("data:")) continue;
    let pending = cache.get(url);
    if (!pending) {
      pending = (async () => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`图片读取失败：${url}（HTTP ${response.status}）。`);
        const blob = await response.blob();
        if (!blob.type.startsWith("image/")) throw new Error(`图片格式无效：${url}（${blob.type || "未知类型"}）。`);
        return dataUrl(blob);
      })();
      cache.set(url, pending);
    }
    const embedded = await pending;
    const probe = new Image();
    probe.src = embedded;
    try {
      await probe.decode();
    } catch (error) {
      throw new Error(`图片无法解码：${url}。`, { cause: error });
    }
    if (image instanceof HTMLImageElement) {
      image.removeAttribute("srcset");
      image.src = embedded;
      await image.decode();
    } else {
      image.setAttribute("href", embedded);
      image.removeAttribute("xlink:href");
    }
  }
}

function prepareClone(card: HTMLElement): HTMLElement {
  const originalElements = [card, ...Array.from(card.querySelectorAll("*"))];
  const clone = card.cloneNode(true);
  if (!(clone instanceof HTMLElement)) throw new Error("无法复制图表卡片。");
  const clonedElements = [clone, ...Array.from(clone.querySelectorAll("*"))];
  let extraWidth = 0;
  originalElements.forEach((element, index) => {
    if (element.closest('[data-export-exclude="true"], .recharts-tooltip-wrapper')) return;
    const size = measureScroll(element);
    const copy = clonedElements[index];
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
  clone.style.width = `${Math.ceil(card.getBoundingClientRect().width + extraWidth)}px`;
  clone.style.maxWidth = "none";
  clone.style.height = "auto";
  clone.style.margin = "0";
  clone.querySelectorAll('[data-export-exclude="true"], .recharts-tooltip-wrapper').forEach((node) => node.remove());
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

async function renderCardBlob(card: HTMLElement, backgroundColor: string): Promise<Blob> {
  if (!card.isConnected) throw new Error("图表尚未挂载，无法导出。请等待图表显示后重试。");
  await document.fonts.ready;
  const clone = prepareClone(card);
  const parent = card.parentElement;
  if (!parent) throw new Error("找不到图表容器，无法导出。");
  const staging = document.createElement("div");
  staging.style.cssText = "position:fixed;left:-100000px;top:0;pointer-events:none";
  staging.setAttribute("aria-hidden", "true");
  staging.appendChild(clone);
  parent.appendChild(staging);
  try {
    await inlineImages(clone);
    const width = Math.ceil(Math.max(clone.scrollWidth, clone.getBoundingClientRect().width));
    const height = Math.ceil(Math.max(clone.scrollHeight, clone.getBoundingClientRect().height));
    if (!width || !height) throw new Error("图表尺寸为空，请等待图表绘制后重试。");
    const ratio = Math.min(2, 12000 / width, 12000 / height, Math.sqrt(64000000 / (width * height)));
    if (ratio < 1) throw new Error(`图表尺寸为 ${width} × ${height}，超出图片导出上限。请减少显示的数据后重试。`);
    const blob = await toBlob(clone, {
      backgroundColor, pixelRatio: ratio, fontEmbedCSS: await embedChartFonts(clone), width, height,
      style: { position: "static", margin: "0" },
    });
    if (!blob) throw new Error("浏览器未能生成 PNG 数据。");
    return blob;
  } finally {
    staging.remove();
  }
}

/** Export a chart card after expanding scroll regions and embedding its images. */
export async function exportChartPng(
  card: HTMLElement,
  fileName: string,
  backgroundColor?: string,
): Promise<void> {
  try {
    const resolvedBg = backgroundColor ?? cardBackground(card);
    const blob = await renderCardBlob(card, resolvedBg);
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
): Promise<void> {
  if (typeof navigator === "undefined" || !navigator.clipboard || typeof ClipboardItem === "undefined") {
    throw new Error("当前浏览器不支持直接复制图片到剪贴板，请改用「导出 PNG」。");
  }
  try {
    const resolvedBg = backgroundColor ?? cardBackground(card);
    const blob = renderCardBlob(card, resolvedBg);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  } catch (error) {
    throw new Error(`复制图片失败：${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}


