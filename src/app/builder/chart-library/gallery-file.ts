import { readChartDocument } from "../../../shared/charts/chart-document";
import { readDocumentFile } from "../../../shared/document-text";
import { pinWorkDestination } from "../work-session-headers";
import type { LibraryCard } from "./chart-library-session";

export function newChartId() {
  return `custom-${Date.now()}-${crypto.randomUUID()}`;
}

interface FileTarget {
  library: string | undefined;
  blocked: () => boolean;
  apply: (card: LibraryCard) => void;
  report: (message: string) => void;
}

/** A selection only belongs to its original editor and library visit. */
export function createGalleryReader() {
  let sequence = 0;
  function cancel() { sequence++; }
  async function read(file: File, target: FileTarget) {
    const revision = ++sequence;
    const destination = pinWorkDestination(target.library);
    const current = () => revision === sequence && destination();
    if (!current() || target.blocked()) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new RangeError("图表文件上限为 2 MiB。");
      const text = await readDocumentFile(file);
      if (!current()) return;
      const next = readChartDocument(text);
      if (target.blocked()) return;
      target.apply({ ...next, id: newChartId(), source: file.name, needsDownload: false });
    } catch (error) {
      if (current()) target.report(`${file.name} · ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { read, cancel };
}
