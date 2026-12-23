import { authoredCanvasRect } from "./figure-canvas-viewport";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { figureAspectInkRange, figureAspectPlotHeightRange, type FigureFrame } from "../../shared/figure-frame";
import { parsePngAspect, pngCanvasPlacement } from "./chart-library/png-aspect";
import paper from "./figure-frame-layout.module.css";

/** Read the applied work in its own layout coordinate system, not a dialog
 * thumbnail or the local canvas zoom. A paper without inner layout retains
 * its content width after subtracting the authored padding and border. */
export function readFigureViewport(card: HTMLElement | null): number | undefined {
  const viewport = card?.closest<HTMLElement>("[data-author-canvas-viewport]") ?? card?.parentElement;
  return viewport?.clientWidth || undefined;
}

export type FigureAspectGeometry = { width: number; plotHeight?: number };

export function readFigureAspectGeometry(card: HTMLElement | null): FigureAspectGeometry | undefined {
  if (!card?.hasAttribute("data-figure-frame") || !card.isConnected || !card.clientWidth) return;
  const body = card.querySelector<HTMLElement>(":scope > [data-frame-ink]");
  const css = getComputedStyle(card);
  const width = Math.ceil(body ? Math.max(authoredCanvasRect(body).width, body.scrollWidth) :
    card.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight));
  if (!Number.isFinite(width) || width < figureAspectInkRange[0] || width > figureAspectInkRange[1]) return;
  const plots = card.querySelectorAll<HTMLElement>("[data-frame-aspect-plot]");
  const height = plots.length === 1 ? Math.round(authoredCanvasRect(plots[0]).height) : 0;
  return { width, ...(height >= figureAspectPlotHeightRange[0] && height <= figureAspectPlotHeightRange[1] ? { plotHeight: height } : {}) };
}

/** Fit a sheet around its content. Landscape reports use their own paper
 * width after respecting authored padding; other sheets keep the measured ink
 * column so increasing their height does not widen or reflow their content. */
export function FrameContent({ frame, children, referenceWidth, naturalPlotPreview }: { frame?: FigureFrame; children: ReactNode; referenceWidth?: number; naturalPlotPreview?: boolean }) {
  const art = useRef<HTMLDivElement>(null);
  const fit = Boolean(frame && (frame.ratio !== "auto" || frame.trimExtraPaper || frame.naturalPlotSize));
  useLayoutEffect(() => {
    const body = art.current;
    const card = body?.parentElement;
    const viewport = card?.closest<HTMLElement>("[data-author-canvas-viewport]") ?? card?.parentElement;
    const aspect = frame ? parsePngAspect(frame.ratio) : null;
    if (!frame || !fit || !body || !card || !viewport) return;
    let alive = true;
    const limits = { aa: 1200, compact: 580, report: 768, poster: 540 } as const;
    const put = (element: HTMLElement, key: string, value: string) => {
      if (element.style.getPropertyValue(key) !== value) element.style.setProperty(key, value);
    };
    const measure = () => {
      if (!alive || !card.isConnected || body.parentElement !== card) return;
      const css = getComputedStyle(card);
      const horizontal = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight) + parseFloat(css.borderLeftWidth) + parseFloat(css.borderRightWidth);
      const vertical = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom) + parseFloat(css.borderTopWidth) + parseFloat(css.borderBottomWidth);
      const available = referenceWidth ?? viewport.clientWidth;
      if (available <= 0 || !Number.isFinite(horizontal + vertical)) return;
      // A fixed sheet has its own ink column. Only automatic layouts follow the editor.
      const limit = limits[frame.layout];
      const column = aspect || frame.layout === "report" ? limit : Math.min(limit, Math.max(272, available));
      let inkWidth = frame.aspectInkWidth ?? Math.max(160, Math.ceil(column - horizontal));
      // Frame the entire authored plot, not the smaller live scrollport.
      // A fixed minimum (rather than the current responsive SVG width)
      // lets ink narrow again when the viewport or chart data changes.
      for (const plot of body.querySelectorAll<HTMLElement>("[data-frame-plot-min-width]")) {
        const intrinsic = Number(plot.dataset.framePlotMinWidth);
        if (plot.clientWidth <= 0 || !Number.isFinite(intrinsic) || intrinsic <= 0) continue;
        const inset = Math.max(0, body.clientWidth - plot.clientWidth);
        inkWidth = Math.max(inkWidth, Math.min(6000, Math.ceil(intrinsic + inset)));
      }
      const measurePaper = () => {
        const inkHeight = Math.max(body.scrollHeight, authoredCanvasRect(body).height);
        return pngCanvasPlacement(Math.ceil(Math.max(inkWidth, body.scrollWidth) + horizontal), Math.ceil(inkHeight + vertical), aspect);
      };
      put(body, "--frame-ink-width", inkWidth + "px");
      let size = measurePaper();
      if (frame.aspectInkWidth === undefined && frame.layout === "report" && aspect && aspect.width > aspect.height && Math.max(size.width, size.height) <= 6000) {
        // Take the roomy width from the newly fitted sheet, never from the
        // previous measured card or the scrolling editor viewport. This lets
        // the report reflow left-to-right without consuming explicit padding.
        const reportInk = Math.floor(size.width - horizontal);
        if (reportInk > inkWidth) {
          inkWidth = reportInk;
          put(body, "--frame-ink-width", inkWidth + "px");
          size = measurePaper();
        }
      }
      // Exports cap at 12k pixels, even choosing 2x. Show the uncropped
      // natural sheet for sizes that cannot fit a legal fixed-ratio PNG.
      if (Math.max(size.width, size.height) > 6000) {
        put(card, "--frame-live-ratio", "auto");
        put(card, "--frame-fit-width", Math.max(column, frame.aspectInkWidth === undefined ? 0 : inkWidth + horizontal) + "px");
      } else {
        card.style.removeProperty("--frame-live-ratio");
        put(card, "--frame-fit-width", size.width + "px");
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    observer.observe(viewport);
    void document.fonts.ready.then(measure);
    return () => {
      alive = false;
      observer.disconnect();
      card.style.removeProperty("--frame-live-ratio");
      card.style.removeProperty("--frame-fit-width");
      body.style.removeProperty("--frame-ink-width");
    };
  }, [fit, frame, referenceWidth]);
  return fit || naturalPlotPreview ? <div ref={art} className={fit ? paper.fitContent : undefined}
    style={fit ? undefined : { display: "contents" }} data-frame-ink={fit ? "" : undefined}>{children}</div> : children;
}
