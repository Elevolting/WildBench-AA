import { authoredCanvasRect } from "../figure-canvas-viewport";
import { awaitPngResource, type pngCaptureSteps } from "./png-capture-step";
import { pngRasterPlacement, pngRasterLimit, type PngAspect } from "./png-aspect";

export function nextFrame(signal: AbortSignal): Promise<void> {
  let frame=0,timeout=0;
  return awaitPngResource(signal, () => new Promise<void>((resolve, reject) => {
    frame = requestAnimationFrame(() => {
      clearTimeout(timeout);
      resolve();
    });
    timeout = window.setTimeout(() => {
      cancelAnimationFrame(frame);
      reject(new Error("等待图表绘制超时。请保持当前页面可见后重试。"));
    }, 1500);
  }), () => { clearTimeout(timeout); cancelAnimationFrame(frame); });
}

function cardExtent(card: HTMLElement) {
  const bounds = authoredCanvasRect(card);
  const width = Math.ceil(Math.max(card.scrollWidth, bounds.width));
  const height = Math.ceil(Math.max(card.scrollHeight, bounds.height));
  return { width, height, visible: bounds.width > 0 && bounds.height > 0 };
}

export async function stableCardSize(card: HTMLElement, signal: AbortSignal): Promise<{ width: number; height: number }> {
  let lastWidth = 0;
  let lastHeight = 0;
  for (let frame = 0; frame < 30; frame++) {
    await nextFrame(signal);
    const { width, height, visible } = cardExtent(card);
    if (visible && width === lastWidth && height === lastHeight) {
      return { width, height };
    }
    lastWidth = width;
    lastHeight = height;
  }
  throw new Error("图表尺寸尚未稳定。请等待图表显示后重试。");
}

// ChartPaper stamps this on the authored section in gallery, Studio and batch.
// Deliberately opt in only these four native data papers; old captures remain unchanged.
export function hasNativeData(clone: HTMLElement) {
  const kind=clone.dataset.chartKind;
  return kind==="histogram" || kind==="bullet" || kind==="area-bubble" || kind==="band-line";
}

/** A cheap but *provisional* reading can only trigger a confirming probe. Refuse
 * early only on an asset-free already laid-out native paper: the same expanded
 * clone, same frame, loaded fonts, no motion, identical size across two frames.
 * Cold fonts, replaced elements, size changes and interrupted probes go through
 * the existing full embed+measure path. Never infer pixels from record counts. */
export async function confirmedOversize(
  clone: HTMLElement, ratio: 2|3|4, aspect: PngAspect | null,
  step: ReturnType<typeof pngCaptureSteps>, parent?: AbortSignal,
) {
  if (document.visibilityState !== "visible" || typeof clone.getAnimations !== "function" ||
      clone.querySelector("img, picture, svg image, canvas, video, iframe, object, embed, input[type=image]")) return;
  const first = cardExtent(clone);
  if (!first.visible || !pngRasterLimit(pngRasterPlacement(first.width, first.height, ratio, aspect))) return;
  const fonts = document.fonts, ready = fonts.ready;
  const settled = () => fonts.status === "loaded" && fonts.ready === ready &&
    !clone.getAnimations({subtree:true}).some(a => a.pending || a.playState === "running");
  if (!settled()) return;
  try {
    return await step("预核展开后的画布", 3_000, async signal => {
      for (let i=0; i<2; i++) {
        await nextFrame(signal);
        const box = cardExtent(clone);
        if (!box.visible || box.width !== first.width || box.height !== first.height || !settled()) return;
      }
      return first;
    });
  } catch {
    // Timing out this optional probe is not proof of an oversized bitmap.
    parent?.throwIfAborted();
  }
}

