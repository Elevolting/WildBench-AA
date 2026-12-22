import { validId } from "../../../shared/work-library";

export function galleryOpenIntent(url: URL): { id: string; protectedInterval: boolean } | undefined {
  const ids = url.searchParams.getAll("open"), modes = url.searchParams.getAll("protected");
  if (ids.length !== 1 || !validId(ids[0]) || (modes.length && (modes.length !== 1 || modes[0] !== "interval"))) return;
  return { id: ids[0], protectedInterval: modes[0] === "interval" };
}

/** A cold-open URL may identify the interval work, but contains no private library or source identity. */
export function setGalleryIntervalLink(id?: string) {
  // The exact library and version, not URL persistence, are authoritative.
  try {
    const url = new URL(window.location.href);
    if (id !== undefined) {
      url.searchParams.set("open", id);
      url.searchParams.set("protected", "interval");
      url.hash = "";
    } else if (url.searchParams.has("protected")) {
      url.searchParams.delete("protected");
      url.searchParams.delete("open");
    } else return;
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  } catch { /* optional URL hint */ }
}
