import { readChartDocument, serializeChartDocument, type ChartAppearance, type ChartDocument } from "../../shared/charts/chart-document";
import { sameDocumentValue } from "../../shared/document-json";
import { apiPrefix } from "../../shared/import-api";
import { itemsRoute, type Item } from "../../shared/work-items";
import { validId } from "../../shared/work-library";
import type { JoinedChange } from "./joined-item";
import { workClient, WorkConflict } from "./studio/work-client";
import { joinedHeaders } from "./work-session-headers";

export interface ChartOperation {
  library: string;
  id: string;
  operationId: string;
  baseVersion: number;
  previous?: { operationId: string; baseVersion: number };
}

function withTheme(chart: ChartDocument, theme: ChartAppearance["theme"]): ChartDocument {
  return { ...chart, appearance: { ...chart.appearance, theme } };
}

// The default AA appearance is omitted in portable JSON. Compare the parsed enum,
// not the presence of libraryAppearance, and patch only that enum on the latest head.
export async function saveChartTheme(base: Item, document: string, operation: ChartOperation,
    attempted?: string): Promise<JoinedChange> {
  const prior = operation.previous;
  if (!validId(base.id) || base.body.id !== base.id || base.body.kind !== "chart" || !Number.isSafeInteger(base.version) ||
      operation.id !== base.id || !validId(operation.library) || !validId(operation.operationId) ||
      !Number.isSafeInteger(operation.baseVersion) || operation.baseVersion < 1 || operation.baseVersion > base.version ||
      Boolean(prior) !== (attempted !== undefined) || (prior && (!validId(prior.operationId) ||
        prior.operationId === operation.operationId || !Number.isSafeInteger(prior.baseVersion) ||
        prior.baseVersion < 1 || prior.baseVersion > operation.baseVersion))) {
    throw new WorkConflict("待保存操作与原图表或版本不符。");
  }
  const check = () => {
    if (joinedHeaders()["X-WildBench-Library"] !== operation.library) throw new WorkConflict("工作库已切换，未写入新库。");
  };
  check();
  const original = readChartDocument(base.body.document);
  const desired = readChartDocument(document);
  const first = attempted === undefined ? desired : readChartDocument(attempted);
  const goal = desired.appearance.theme;
  if (first.appearance.theme === original.appearance.theme ||
      !sameDocumentValue(withTheme(original, first.appearance.theme), first) ||
      !sameDocumentValue(withTheme(original, goal), desired)) {
    throw new WorkConflict("此待稿只能修改现有图表的图卡皮肤。");
  }

  async function latest() {
    check();
    const item = await workClient.read(base.id);
    check();
    if (item.id !== base.id || item.body.id !== base.id || item.body.kind !== "chart" ||
        !Number.isSafeInteger(item.version) || item.version < base.version) throw new WorkConflict("图表身份或版本不符。");
    const chart = readChartDocument(item.body.document);
    if (chart.spec.kind !== original.spec.kind) throw new WorkConflict("图型已改变，未覆盖原图。请保留待稿核对。");
    return { item, chart };
  }

  async function accepted(head: Item, intent: Pick<ChartOperation, "operationId" | "baseVersion">): Promise<number | null> {
    check();
    const message = "无法核对图表操作与活动版本，请保留待稿并检查工作库和回收站。";
    try {
      const response = await fetch(apiPrefix + itemsRoute + "/" + encodeURIComponent(head.id) + "/receipt", {
        headers: { ...joinedHeaders(), "X-WildBench-Operation": intent.operationId, "X-WildBench-Receipt-Kind": "chart" },
        cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(message);
      const { version, acceptedVersion } = await response.json();
      check();
      if (version !== head.version || (acceptedVersion !== null && (!Number.isSafeInteger(acceptedVersion) ||
          acceptedVersion <= intent.baseVersion || acceptedVersion > version))) throw new Error(message);
      return acceptedVersion;
    } catch (cause) { throw new WorkConflict(message, { cause }); }
  }

  const conflict = "图卡皮肤已在其他页面修改。本次输入已保留，未覆盖工作库。";
  for (let attempt = 0; attempt < 3; attempt++) {
    const { item, chart } = await latest();
    const from = prior && (await accepted(item, prior)) !== null ? first.appearance.theme : original.appearance.theme;
    const recorded = item.version > operation.baseVersion ? await accepted(item, operation) : null;
    const current = chart.appearance.theme;
    if (recorded !== null || current === goal) {
      if (current !== goal) throw new WorkConflict(conflict);
      if (recorded === null && from !== goal) throw new WorkConflict("当前皮肤相同，但未确认本次操作，请保留待稿核对。");
      return { before: item, after: item };
    }
    if (current !== from) throw new WorkConflict(conflict);
    const next = serializeChartDocument(withTheme(chart, goal));
    let uncertain = false, saved: Item | undefined;
    check();
    try {
      saved = await workClient.save(item, next, { operationId: operation.operationId, verify: () => { uncertain = true; } });
    } catch (error) {
      // A CAS miss created no revision. An ambiguous response is read back, not resubmitted.
      if (!uncertain && error instanceof WorkConflict && attempt < 2) continue;
      if (!uncertain) throw error;
    }
    check();
    if (saved && (saved.id !== item.id || saved.body.id !== item.id || saved.body.kind !== "chart" ||
        saved.version !== item.version + 1 || saved.body.document !== next)) {
      throw new Error("回执与图表提交不一致，请保留待稿。");
    }
    if (!uncertain && saved) return { before: item, after: saved };
    const head = await latest();
    if (await accepted(head.item, operation) !== item.version + 1) {
      throw new Error("未确认图表保存凭据，当前活动版本 v" + head.item.version + "。请保留待稿并核对。");
    }
    if (head.chart.appearance.theme !== goal) throw new WorkConflict(conflict);
    // Do not let undo of an old receipt erase a newer palette, label or data edit.
    const inverse = serializeChartDocument(withTheme(head.chart, from));
    return { before: { ...item, body: { ...item.body, document: inverse } }, after: head.item };
  }
  throw new WorkConflict("工作库持续变化，未覆盖其他修改。");
}
