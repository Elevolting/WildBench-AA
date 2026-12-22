import {isCenterPrivateMatrixText,centerPrivateMatrixNotice} from "./center-private-matrix-policy";
import { serializeChartDocument } from "../../../shared/charts/chart-document";
import { readChartWorkDocument } from "../../../shared/charts/chart-work-document";
import type { Item } from "../../../shared/work-items";
import { validId, type WorkSnapshot } from "../../../shared/work-library";

type Entry = WorkSnapshot | Item;

/** The ordinary download is never a private recovery artifact. */
export function projectWorkPortableEntry(entry: Entry): { entry: Entry; visualOnly: boolean } {
  const { body, id, version } = entry;
  if ("kind" in body && body.kind==="matrix" && isCenterPrivateMatrixText(body.document)) throw new TypeError(centerPrivateMatrixNotice);
  if (!("kind" in body) || body.kind !== "chart") return { entry, visualOnly: false };
  const chart = readChartWorkDocument(body.document);
  if (chart.kind === "ordinary") return { entry, visualOnly: false };
  if (!validId(id) || body.id !== id || !Number.isSafeInteger(version) || version < 1) {
    throw new TypeError("保护图表的作品标识或版本无效，未生成便携文件。");
  }
  // Rebuild the envelope rather than spreading untrusted work/body fields.
  return {
    entry: { id, version, body: { id, kind: "chart", document: serializeChartDocument(chart.visual) } },
    visualOnly: true,
  };
}
