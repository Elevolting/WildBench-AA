import { useEffect, useRef, type ChangeEvent, type MouseEvent } from "react";
import type { ChartExample } from "../../../shared/catalog/charts/chart-examples";
import { releasePresets } from "../../../shared/catalog/charts/release-presets";
import { serializeChartDocument } from "../../../shared/charts/chart-document";
import { downloadJson } from "../download-json";
import type { useChartLibrarySession } from "./chart-library-session";
import { chartExamples } from "./examples";
import type { createGalleryReader } from "./gallery-file";
import type { useChartImage } from "./use-chart-image";

export const allBuiltInCharts: ChartExample[] = [...chartExamples, ...releasePresets];

type Documents = Pick<ReturnType<typeof useChartLibrarySession>, "select" | "save" | "shared" | "current"> & {
  library: string | undefined;
  reader: ReturnType<typeof createGalleryReader>;
  image: ReturnType<typeof useChartImage>;
  preventDraftReplacement: () => boolean;
  editingInline: () => boolean;
  reset: () => void;
  setError: (message: string) => void;
};

export function useGalleryDocuments({ shared, current, select, save, library, reader, image,
    preventDraftReplacement, editingInline, reset, setError }: Documents) {
  const input = useRef<HTMLInputElement>(null);
  const work = shared?.read();
  const { allowExportActivation, exportSavedJson, styleDraft } = image;

  useEffect(() => {
    function openLinkedChart(event?: HashChangeEvent) {
      const hash = window.location.hash.slice(1);
      const linked =
        allBuiltInCharts.find((example) => example.id === hash) ??
        chartExamples.find((example) => example.spec.kind === hash);
      if (linked) {
        if (preventDraftReplacement()) {
          if (event) window.history.replaceState(null, "", event.oldURL);
          return;
        }
        reset();
        select(linked.id);
      }
    }
    // Joining starts a directory read. Resolve a preset link only after that
    // read, never over an explicit saved work, a new navigation or a draft.
    const initialHash = window.location.hash;
    const joining = shared?.read().status === "loading" && initialHash ? shared.pending()[0] : undefined;
    let active = true;
    if (joining) {
      void joining.then(loaded => {
        if (active && loaded && shared?.viewLibrary() && shared.read().status === "template" &&
            window.location.hash === initialHash) openLinkedChart();
      });
    } else openLinkedChart();
    window.addEventListener("hashchange", openLinkedChart);
    return () => {
      active = false;
      window.removeEventListener("hashchange", openLinkedChart);
      reader.cancel();
    };
  }, [preventDraftReplacement, select, reset, shared, reader]);

  function exportDocument(event: MouseEvent<HTMLButtonElement>) {
    if (!allowExportActivation(event) || editingInline()) return;
    const download = () => downloadJson(serializeChartDocument({ spec: current.spec, appearance: current.appearance }),
      `chart-${current.spec.kind}${styleDraft ? "-pending" : ""}.json`);
    // Only a live, saved chart needs a head check. A local draft is also
    // the user's offline recovery copy and must stay downloadable.
    if (work?.base?.version && !work.dirty) return exportSavedJson(download);
    try {
      download();
      if (!shared && current.needsDownload) save({ ...current, needsDownload: false });
    } catch (issue) {
      setError(`图表 JSON 下载失败。${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    await reader.read(file, {
      library, blocked: preventDraftReplacement, report: setError,
      apply: next => {
        save(next);
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        reset();
      },
    });
  }

  function selectChart(chart: ChartExample) {
    if (preventDraftReplacement()) return;
    reset();
    select(chart.id);
    const isRelease = releasePresets.some((item) => item.id === chart.id);
    const fragment = chart.id.startsWith("custom-") ? "" : isRelease ? `#${chart.id}` : `#${chart.spec.kind}`;
    window.history.replaceState(null, "", window.location.pathname + window.location.search + fragment);
  }
  return { input, loadFile, exportDocument, selectChart };
}
