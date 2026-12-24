import { privateDerivedHandoffBindingOf } from "../../../shared/private-derived-handoff-binding";
import {isCenterPrivateMatrixText,centerPrivateMatrixNotice} from "./center-private-matrix-policy";
import { fixedOriginOf } from "../../../shared/participant-fixed-origin";
import { gainOriginOf } from "../../../shared/participant-gain-origin";
import { serializeChartDocument } from "../../../shared/charts/chart-document";
import { readChartWorkDocument } from "../../../shared/charts/chart-work-document";
import type { Item } from "../../../shared/work-items";
import { validId, type WorkSnapshot } from "../../../shared/work-library";

type Entry = WorkSnapshot | Item;

/** The ordinary download is never a private recovery artifact. */
export function projectWorkPortableEntry(entry: Entry): { entry: Entry; visualOnly: boolean } {
  const { body, id, version } = entry;
  if ("kind" in body && body.kind === "matrix") {
    if (isCenterPrivateMatrixText(body.document)) throw new TypeError(centerPrivateMatrixNotice);
    // The ordinary import cannot attach a private source revision in another work.
    // A complete local Studio document is useful, but is not a portable copy.
    if (privateDerivedHandoffBindingOf(body.document) || fixedOriginOf(body.document) || gainOriginOf(body.document)) {
      throw new TypeError("固定侧或增益作品的来源绑定原工作库，不能生成可「导入为副本」的便携 JSON。请在原库的 Studio 保存完整可编辑 JSON；要恢复原库和历史，请使用整库备份。");
    }
  }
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
