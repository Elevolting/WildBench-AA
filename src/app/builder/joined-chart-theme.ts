import { readChartDocument, serializeChartDocument, type ChartAppearance, type ChartDocument } from "../../shared/charts/chart-document";
import { sameDocumentValue } from "../../shared/document-json";
import { apiPrefix } from "../../shared/import-api";
import { itemsRoute, normalizeDocument, type Item } from "../../shared/work-items";
import { validId } from "../../shared/work-library";
import { styleKey, withFigure } from "./chart-library/figure-field";
import type { JoinedChange } from "./joined-item";
import { workClient, WorkConflict } from "./studio/work-client";
import { joinedHeaders, pinWorkDestination } from "./work-session-headers";

export interface ChartOperation {
  library: string;
  id: string;
  operationId: string;
  baseVersion: number;
  previous?: { operationId: string; baseVersion: number };
  undoOf?: string;
}

interface Projection<T extends string> {
  label: "图卡皮肤" | "标题" | "图表样式";
  value: (chart: ChartDocument) => T;
  apply: (chart: ChartDocument, value: T) => ChartDocument;
}

const theme: Projection<ChartAppearance["theme"]> = {
  label: "图卡皮肤",
  value: chart => chart.appearance.theme,
  apply: (chart, value) => ({ ...chart, appearance: { ...chart.appearance, theme: value } }),
};
const title: Projection<string> = {
  label: "标题",
  value: chart => chart.spec.title,
  apply: (chart, value) => ({ ...chart, spec: { ...chart.spec, title: value } }),
};

const figure: Projection<string> = {
  label: "图表样式",
  value: chart => styleKey(chart.appearance.figureStyle),
  apply: withFigure,
};

// The default AA appearance is omitted in portable JSON. Compare parsed fields,
// never the presence of libraryAppearance or the position of a work in the list.
export function saveChartTheme(base: Item, document: string, operation: ChartOperation,
    attempted?: string): Promise<JoinedChange> {
  return saveField(theme, base, document, operation, attempted);
}

export function saveChartTitle(base: Item, document: string, operation: ChartOperation,
    attempted?: string): Promise<JoinedChange> {
  return saveField(title, base, document, operation, attempted);
}

export function saveChartFigure(base: Item, document: string, operation: ChartOperation,
    attempted?: string): Promise<JoinedChange> {
  return saveField(figure, base, document, operation, attempted);
}

// Only these three projections can enter. Reapply one field to the active head;
// never replay a stale chart body over another editor's data or appearance.
async function saveField<T extends string>(field: Projection<T>, base: Item, document: string,
    operation: ChartOperation, attempted?: string): Promise<JoinedChange> {
  const prior = operation.previous;
  if (!validId(base.id) || base.body.id !== base.id || base.body.kind !== "chart" || !Number.isSafeInteger(base.version) ||
      operation.id !== base.id || !validId(operation.library) || !validId(operation.operationId) ||
      !Number.isSafeInteger(operation.baseVersion) || operation.baseVersion < 1 || operation.baseVersion > base.version ||
      (operation.undoOf !== undefined && (field.label !== figure.label || prior || !validId(operation.undoOf) ||
        operation.undoOf === operation.operationId || operation.baseVersion < 2)) ||
      Boolean(prior) !== (attempted !== undefined) || (prior && (!validId(prior.operationId) ||
        prior.operationId === operation.operationId || !Number.isSafeInteger(prior.baseVersion) ||
        prior.baseVersion < 1 || prior.baseVersion > operation.baseVersion))) {
    throw new WorkConflict("待保存操作与原图表或版本不符。");
  }
  const current = pinWorkDestination(operation.library);
  const check = () => {
    if (!current()) throw new WorkConflict("工作库已切换，未写入新库。请回原工作库核对待稿。");
  };
  check();
  const original = readChartDocument(base.body.document);
  const desired = readChartDocument(document);
  const first = attempted === undefined ? desired : readChartDocument(attempted);
  const goal = field.value(desired);
  if (field.value(first) === field.value(original) ||
      !sameDocumentValue(field.apply(original, field.value(first)), first) ||
      !sameDocumentValue(field.apply(original, goal), desired)) {
    throw new WorkConflict("此待稿只能修改现有图表的" + field.label + "。");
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

  async function receipt(head: Item, intent: Pick<ChartOperation, "operationId" | "baseVersion">,
      allowAdvance = false): Promise<{ version: number; acceptedVersion: number | null }> {
    check();
    const message = "无法核对图表操作与活动版本，请保留待稿并检查工作库和回收站。";
    let proof: { version: number; acceptedVersion: number | null };
    try {
      const response = await fetch(apiPrefix + itemsRoute + "/" + encodeURIComponent(head.id) + "/receipt", {
        headers: { ...joinedHeaders(), "X-WildBench-Operation": intent.operationId, "X-WildBench-Receipt-Kind": "chart" },
        cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      if (response.status === 404 && (await response.json())?.error === "NOT_FOUND") {
        throw new WorkConflict("原图已不在活动工作库中，请保留待稿并检查回收站。");
      }
      if (!response.ok) throw new Error(message);
      proof = await response.json();
      const { version, acceptedVersion } = proof;
      if (!Number.isSafeInteger(version) || version < head.version || (!allowAdvance && version !== head.version) ||
          (acceptedVersion !== null && (!Number.isSafeInteger(acceptedVersion) ||
          acceptedVersion <= intent.baseVersion || acceptedVersion > version))) throw new Error(message);
    } catch (cause) {
      check(); // A real library switch is still a conflict, even if the old reply failed too.
      if (cause instanceof WorkConflict) throw cause;
      // No response or usable proof is not evidence of a competing edit.
      throw new Error(message, { cause });
    }
    check();
    return proof;
  }

  async function accepted(head: Item, intent: Pick<ChartOperation, "operationId" | "baseVersion">) {
    return (await receipt(head, intent)).acceptedVersion;
  }

  const conflict = field.label + "已在其他页面修改。本次输入已保留，未覆盖工作库。";
  for (let attempt = 0; attempt < 3; attempt++) {
    const { item, chart } = await latest();
    const from = prior && (await accepted(item, prior)) !== null ? field.value(first) : field.value(original);
    const recorded = item.version > operation.baseVersion ? await accepted(item, operation) : null;
    if (operation.undoOf && recorded === null) {
      const owner = { operationId: operation.undoOf, baseVersion: operation.baseVersion - 1 };
      if (item.version !== operation.baseVersion || await accepted(item, owner) !== item.version) {
        throw new WorkConflict("图表已更新，不能撤销旧版本。工作库未覆盖，请下载或放弃待核对的撤销稿。");
      }
    }
    const current = field.value(chart);
    if (recorded !== null || current === goal) {
      if (current !== goal) throw new WorkConflict(conflict);
      if (recorded === null && from !== goal) {
        const name = field.label === "图卡皮肤" ? "皮肤" : field.label;
        throw new WorkConflict("当前" + name + "相同，但未确认本次操作，请保留待稿核对。");
      }
      return { before: item, after: item };
    }
    if (current !== from) throw new WorkConflict(conflict);
    // Save and compare exactly the bytes the transport normalizes. Introducing
    // the first style can change libraryAppearance property order.
    const next = normalizeDocument("chart", serializeChartDocument(field.apply(chart, goal)));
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
    // A first 200 proves a revision, not the current active head. Only fetch the
    // entire chart again if another edit overtook us or delivery was uncertain.
    let minimum = item.version;
    if (!uncertain && saved) {
      const found = await receipt(saved, operation, true);
      check();
      if (found.acceptedVersion !== saved.version) throw new WorkConflict("未确认图表保存凭据，请保留待稿并核对。");
      if (found.version === saved.version) return { before: item, after: saved };
      minimum = found.version;
    }
    const head = await latest();
    if (head.item.version < minimum || await accepted(head.item, operation) !== item.version + 1) {
      throw new Error("未确认图表保存凭据，当前活动版本 v" + head.item.version + "。请保留待稿并核对。");
    }
    if (field.value(head.chart) !== goal) throw new WorkConflict(conflict);
    // Do not let undo of an old receipt erase a newer palette, label or data edit.
    const inverse = serializeChartDocument(field.apply(head.chart, from));
    return { before: { ...item, body: { ...item.body, document: inverse } }, after: head.item };
  }
  throw new WorkConflict("工作库持续变化，未覆盖其他修改。");
}
