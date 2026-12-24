import { useMemo, useState } from "react";
import { type LibraryCard } from "./chart-library-session";
import { savedViews, type ViewOwner, type ViewPanel } from "../saved-work-view";
import type { joinedCharts } from "./joined-charts";

type PanelInput = {
  current: LibraryCard;
  library?: string;
  shared?: ReturnType<typeof joinedCharts>;
  blank: boolean;
  editor: "open" | "collapsed" | null;
  setEditor: (mode: "open") => void;
  suspended: boolean;
};

export function useGalleryPanel({ current, library, shared, blank, editor, setEditor, suspended }: PanelInput) {
  const work = shared?.read();
  const [panelMode, setPanelMode] = useState<{ key: string; mode: "visual" | "json" }>();
  const displayId = current.id;
  const captured = shared?.viewLibrary();
  const baseId = work?.base?.id;
  const baseVersion = work?.base?.version;
  const eligible = !current.protectedBox && !current.protectedInterval && !blank;
  const serverReady = eligible && work?.status === "saved" && !work.dirty && !work.copying &&
    !work.review && !work.templateDraft && !work.edits?.files.length;
  const viewOwner = useMemo<ViewOwner | undefined>(() => serverReady && library && captured === library &&
    baseId === displayId && baseVersion ? {
      editor: "gallery-chart", joinedLibrary: library, displayWork: displayId, source: "saved",
      confirmed: { library, id: baseId, version: baseVersion },
    } : undefined, [serverReady, library, captured, displayId, baseId, baseVersion]);
  const viewKey = JSON.stringify([library ?? null, displayId]);
  const effectivePanelMode = panelMode?.key === viewKey ? panelMode.mode : "visual";
  const ownerPending = eligible && (work?.status === "loading" || work?.status === "saving");
  function rememberPanel(panel: ViewPanel) {
    setPanelMode({ key: viewKey, mode: panel === "closed" ? effectivePanelMode : panel });
    savedViews.recordUserChange(viewOwner, { panel });
  }
  // Read once on entry to a confirmed work. A deliberate opening or an
  // existing draft wins even when the directory was still loading.
  if (panelMode && panelMode.key !== viewKey) {
    setPanelMode(undefined);
  } else if (!panelMode && !suspended && viewOwner) {
    const panel = editor === null ? savedViews.read(viewOwner)?.panel : undefined;
    setPanelMode({ key: viewKey, mode: panel === "json" ? "json" : "visual" });
    if (panel === "visual" || panel === "json") setEditor("open");
  }

  return { viewOwner, viewKey, ownerPending, effectivePanelMode, rememberPanel };
}
