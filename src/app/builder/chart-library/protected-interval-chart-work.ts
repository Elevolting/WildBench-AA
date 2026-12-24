import { intervalChartWorkHeader, intervalChartWorkMode } from "../../../shared/charts/chart-work-document";
import { readProtectedIntervalDocument, serializeProtectedIntervalDocument } from "../../../shared/charts/protected-interval-document";
import { apiPrefix } from "../../../shared/import-api";
import { itemsRoute, type Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { WorkConflict } from "../studio/work-client";
import { joinedHeaders } from "../work-session-headers";

export class ProtectedIntervalChartRefused extends WorkConflict {}

function scope(library: string, id: string, stillCurrent: () => boolean) {
  const check = () => {
    if (!validId(library) || !validId(id) || joinedHeaders()["X-WildBench-Library"] !== library || !stillCurrent()) {
      throw new WorkConflict("工作库或本次区间图操作已变化，请回原库核对。");
    }
  };
  check();
  const headers = { ...joinedHeaders(), [intervalChartWorkHeader]: intervalChartWorkMode };
  return { check, headers, path: apiPrefix + itemsRoute + "/" + encodeURIComponent(id) };
}

/** Exact joined Gallery reads may opt into the private native chart. Not a portable reader. */
export async function readGalleryChartItem(library: string, id: string, stillCurrent = () => true): Promise<Item> {
  const { check, headers, path } = scope(library, id, stillCurrent);
  const response = await fetch(path, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
  const item = await response.json();
  check();
  if (!response.ok || item?.id !== id || item.body?.id !== id || item.body.kind !== "chart" ||
      typeof item.body.document !== "string" || !Number.isSafeInteger(item.version) || item.version < 1) {
    throw new WorkConflict("无法核对图表库中的指定作品及版本，请重新打开。");
  }
  return item;
}

/** Only one PUT. The caller must establish the resulting exact head and active receipt. */
export async function submitProtectedIntervalChart(library: string, pending: Item, operationId: string,
  stillCurrent = () => true): Promise<void> {
  const { id, version, body } = pending;
  const { check, headers, path } = scope(library, id, stillCurrent);
  if (body.id !== id || body.kind !== "chart" || !validId(operationId) || !Number.isSafeInteger(version) ||
      version < 0 || version >= Number.MAX_SAFE_INTEGER) throw new ProtectedIntervalChartRefused("区间作品或提交标识无效。");
  const document = serializeProtectedIntervalDocument(readProtectedIntervalDocument(body.document));
  check();
  const response = await fetch(path, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(8000), body: JSON.stringify({
      baseVersion: version, operationId, body: { id, kind: "chart", document },
    }),
  });
  check();
  if (response.ok) return;
  const issue = await response.json().catch(() => null);
  check();
  if (issue?.error === "INTERVAL_CHART_SOURCE_CONFLICT") {
    throw new ProtectedIntervalChartRefused("工作库中的区间原值、作品版本或框选已变化；没有写入，请重新核对。");
  }
  if (response.status === 403 || issue?.error === "LIBRARY_CHANGED") {
    throw new ProtectedIntervalChartRefused("工作库未加入或已切换；没有写入。");
  }
  if (response.status === 400 || response.status === 422) {
    throw new ProtectedIntervalChartRefused("区间原值或保护格式未通过核对；没有写入。");
  }
  throw new Error("未收到可核对的区间图表提交回执。");
}

export async function galleryChartReceipt(library: string, id: string, version: number, operationId: string,
  stillCurrent = () => true): Promise<boolean> {
  const { check, headers, path } = scope(library, id, stillCurrent);
  if (!validId(operationId) || !Number.isSafeInteger(version) || version < 1) return false;
  const response = await fetch(path + "/receipt", {
    headers: { ...headers, "X-WildBench-Operation": operationId, "X-WildBench-Receipt-Kind": "chart" },
    cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  const proof = await response.json();
  check();
  return response.ok && proof?.version === version && proof.acceptedVersion === version;
}
