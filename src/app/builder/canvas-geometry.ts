/** This is screen-only geometry. Artwork keeps the same layout coordinate space
 * and export can recover its exact rectangle from the owned transform. */
export function authoredCanvasRect(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const scale = Number(element.closest<HTMLElement>("[data-author-canvas-scale]")?.dataset.authorCanvasScale) || 1;
  if (scale === 1) return { width: rect.width, height: rect.height };
  // CSS transforms are represented as float32 on some engines. Normalize
  // before any caller rounds upward to a raster pixel.
  const layoutUnits = (value: number) => Math.round(value / scale * 64) / 64;
  return { width: layoutUnits(rect.width), height: layoutUnits(rect.height) };
}

export type ZoomAnchor = { x: number; y: number; left: number; top: number; scale: number; ticket?: number };

export function zoomOffset(point: ZoomAnchor, scale: number) {
  return {
    left: Math.max(0, point.left * scale / point.scale - point.x),
    top: Math.max(0, point.top * scale / point.scale - point.y),
  };
}

export function canvasSize(art: HTMLElement, viewport: HTMLElement) {
  const layout = authoredCanvasRect(art);
  return {
    width: Math.max(layout.width, art.scrollWidth),
    height: Math.max(layout.height, art.scrollHeight),
    available: viewport.clientWidth,
    origin: art.offsetLeft,
    maxHeight: Math.max(180, Math.floor(window.innerHeight * 0.65) - 2),
  };
}
