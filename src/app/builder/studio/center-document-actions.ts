import { isProtectedChartWorkText } from "../../../shared/charts/chart-work-document";
import { sameDocumentValue } from "../../../shared/document-json";
import { itemsRoute, normalizeDocument } from "../../../shared/work-items";
import { readModelArtwork } from "../../../shared/model-artwork";
import { workRoute, type WorkSummary } from "../../../shared/work-library";
import { downloadJson } from "../download-json";
import { joinedHeaders, pinWorkVisit } from "../work-session-headers";
import { centerDocument, namedDocument, type CenterEntry as Entry } from "./center-entry-inputs";
import { CenterGalleryIntervalRequired, isCenterGalleryIntervalDenied } from "./center-gallery-interval-open";
import { centerPrivateMatrixNotice, isCenterPrivateMatrixText } from "./center-private-matrix-policy";
import { centerIntervalNotice, isCenterIntervalDenied } from "./center-studio-open";
import { request, WorkConflict } from "./work-client";
import { projectWorkPortableEntry } from "./work-portable-export";

/** Ordinary Work Center I/O only. Explicit opens, pending intents and UI selection checks remain at their existing boundaries. */
async function ordinaryCenterRequest<T>(pending: Promise<T>) {
  try { return await pending; }
  catch (error) {
    if (isCenterIntervalDenied(error)) throw new WorkConflict(centerIntervalNotice);
    if (isCenterGalleryIntervalDenied(error)) throw new CenterGalleryIntervalRequired();
    throw error;
  }
}

async function fetchVersion(work: WorkSummary): Promise<Entry> {
  const check = pinWorkVisit(joinedHeaders()["X-WildBench-Library"]);
  const path = work.kind === "ranking" ? workRoute : itemsRoute;
  const value = await ordinaryCenterRequest(request<Entry>(path + "/" + work.id));
  check();
  if (value?.id !== work.id || value.body?.id !== work.id ||
      ("dataset" in value.body ? "ranking" : value.body.kind) !== work.kind || value.version !== work.version) throw new WorkConflict("原作品已经变化，请刷新后再操作。");
  if ("kind" in value.body && value.body.kind === "matrix" && isCenterPrivateMatrixText(value.body.document)) {
    throw new WorkConflict(centerPrivateMatrixNotice);
  }
  return value;
}

async function write({ body, id, version }: Entry, title?: string) {
  if ("kind" in body && body.kind === "chart" && isProtectedChartWorkText(body.document)) {
    throw new WorkConflict("受保护箱线图请通过「打开」前往图表库修改标题；原件未更改。");
  }
  const path = "dataset" in body ? workRoute : itemsRoute;
  const payload = "dataset" in body
    ? { ...body, id, updatedAt: new Date().toISOString(), dataset: { ...body.dataset, title: title ?? body.dataset.title } }
    : { ...body, id, document: normalizeDocument(body.kind, namedDocument(body.kind, centerDocument(body.document), title)) };
  const check = pinWorkVisit(joinedHeaders()["X-WildBench-Library"]);
  const result = await request<{ snapshot: Entry }>(path + "/" + id, {
    body: payload, baseVersion: version, operationId: crypto.randomUUID(),
  }, "PUT");
  check();
  const saved = result?.snapshot;
  if (saved?.id !== id || saved.version !== version + 1 || !sameDocumentValue(saved.body, payload)) {
    throw new WorkConflict("保存回执与提交的作品不一致，请刷新原工作库核对版本。");
  }
  return saved;
}

// Do not fetch arbitrary URLs in a restored file. Only permit the same built-in artwork paths as readModelArtwork.
async function portable(source: Entry) {
  if ("kind" in source.body && source.body.kind === "matrix" && isCenterPrivateMatrixText(source.body.document)) {
    throw new WorkConflict(centerPrivateMatrixNotice);
  }
  const check = pinWorkVisit(joinedHeaders()["X-WildBench-Library"]);
  const { entry, visualOnly } = projectWorkPortableEntry(source);
  async function inline(src: string) {
    if (!src.startsWith("/img/builder-providers/")) return src;
    const url = new URL(src, location.origin);
    if (url.origin !== location.origin || !url.pathname.startsWith("/img/builder-providers/")) throw new TypeError("图标路径无效。");
    const response = await fetch(url, { redirect: "error" });
    const blob = await response.blob();
    if (!response.ok || !blob.type.startsWith("image/")) throw new Error("无法嵌入图标：" + src);
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob.slice(0, blob.size, blob.type.split(";")[0]));
    });
  }
  const item = entry.body;
  const doc = "document" in item ? centerDocument(item.document) : item;
  const artwork = doc.artwork === undefined ? undefined : readModelArtwork(doc.artwork);
  const embedded = {
    ...doc,
    ...(artwork && { artwork: { ...artwork, logos: await Promise.all(artwork.logos.map(inline)) } }),
    ...("logo" in doc && typeof doc.logo === "string" && { logo: await inline(doc.logo) }),
  };
  check();
  const body = "document" in item ? { ...item, document: JSON.stringify(embedded) } : embedded;
  const text = JSON.stringify({ ...entry, body });
  if (new Blob([text]).size > 32 * 1024 * 1024 - 256) throw new Error("便携文件超过上限，请改用整库备份。");
  downloadJson(text, entry.id + "-portable.json");
  return visualOnly;
}

export {
  fetchVersion as readCenterVersion, ordinaryCenterRequest as requestOrdinaryCenter,
  write as writeCenterDocument, portable as exportCenterPortable,
};
