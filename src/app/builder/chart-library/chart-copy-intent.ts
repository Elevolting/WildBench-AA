import { asStaticChartTemplate } from "./template-captions";
import { apiPrefix } from "../../../shared/import-api";
import { itemsRoute, normalizeDocument, type Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { workClient, WorkConflict } from "../studio/work-client";
import { styleKey, validStyleKey, withFigure } from "./figure-field";
import { readChartDocument, serializeChartDocument } from "./chart-document";
import type { LibraryCard } from "./chart-library-session";
import { joinedHeaders } from "../work-session-headers";

// One unresolved creation per library and source. Keep the legacy six-key
// copy marker unchanged. Only a built-in's first Figure edit adds a style;
// never persist chart data, private artwork or an arbitrary document here.
export interface CopyIntent {
  library: string;
  source: string;
  version: number;
  id: string;
  operationId: string;
  digest: string;
  templateStyle?: string;
}
const prefix = (library: string) => "wildbench.chart-copy.v1." + library + ".";
const key = (i: CopyIntent) => prefix(i.library) + i.source;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const changed = "副本记录或工作库已变更，请刷新核对。";
const storage = "无法核对浏览器中的副本记录，请检查存储权限和空间，并下载当前图表 JSON。";
const mismatch = "副本已变更、移入回收站或与原操作不符，请在作品中心核对。";
const unavailable = "无法核实副本，请保留当前图表并稍后核对。";
const missing = "未查到副本。请选中同一原图、版本和内容，再核对并重试副本。";

function read(name: string, library: string): CopyIntent | undefined {
  try {
    const raw = localStorage.getItem(name);
    if (raw === null) return;
    if (raw.length > 512 * 1024) throw new Error();
    const item = JSON.parse(raw) as CopyIntent;
    if (item.templateStyle !== undefined ? item.version !== 0 || item.templateStyle === "null" ||
        !validStyleKey(item.templateStyle) || Object.keys(item).length !== 7
        : raw.length > 1024 || Object.keys(item).length !== 6) throw new Error();
    if (item.library === library && validId(library) && validId(item.source) && key(item) === name &&
        Number.isSafeInteger(item.version) && item.version >= 0 && validId(item.id) && item.id !== item.source &&
        item.id.startsWith("custom-") && uuid.test(item.id.slice(7)) && validId(item.operationId) &&
        uuid.test(item.operationId) && typeof item.digest === "string" && /^[0-9a-f]{64}$/.test(item.digest) &&
        JSON.stringify(item) === raw) return item;
  } catch { /* Treat damaged or inaccessible storage as unresolved, not empty. */ }
  throw new WorkConflict(storage);
}

export function pendingCopies(library: string) {
  const files: CopyIntent[] = [];
  let issue = "";
  if (library && joinedHeaders()["X-WildBench-Library"] === library) try {
    for (let n = 0; n < localStorage.length; n++) {
      const name = localStorage.key(n);
      if (!name?.startsWith(prefix(library))) continue;
      try {
        const file = read(name, library);
        if (file) files.push(file);
      } catch { issue = storage; }
    }
  } catch { issue = storage; }
  return { files, issue };
}

async function digest({ library, source, version, id, operationId }: CopyIntent, document: string) {
  const bytes = new TextEncoder().encode(JSON.stringify([library, source, version, id, operationId, document]));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

// A draft style is useful only with its own built-in template. A changed
// template, an edited marker or the same ID in another library is not a match.
export async function templatePreview(file: CopyIntent, template: LibraryCard) {
  if (file.source !== template.id || file.version !== 0 || !file.templateStyle ||
      template.source !== null || file.library !== joinedHeaders()["X-WildBench-Library"]) {
    throw new WorkConflict(changed);
  }
  const legacy = withFigure(template, file.templateStyle);
  const staticDraft = { ...legacy, spec: asStaticChartTemplate(template.id, legacy.spec) };
  // Strong receipt equality selects the exact old or new document. Legacy
  // requests must not become retries of a rewritten template.
  const candidates = staticDraft.spec === legacy.spec ? [legacy] : [staticDraft, legacy];
  for (const draft of candidates) {
    const document = normalizeDocument("chart", serializeChartDocument(draft));
    const matches = await digest(file, document) === file.digest;
    if (file.library !== joinedHeaders()["X-WildBench-Library"] || JSON.stringify(read(key(file), file.library)) !== JSON.stringify(file)) break;
    if (matches) return draft;
  }
  throw new WorkConflict("模板内容或保存记录已变化，未套用待保存样式。");
}

// GET detail alone can return a trashed work. The receipt reads its *active*
// head and the immutable creating operation together. A receipt 404 is NOT
// permission to create. A newer revision is never adopted as the saved copy.
async function inspect(intent: CopyIntent, check: () => void) {
  const url = apiPrefix + itemsRoute + "/" + intent.id;
  try {
    check();
    const response = await fetch(url, { headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(8000) });
    const item = await response.json();
    check();
    if (response.status === 404 && item?.error === "NOT_FOUND") return null;
    if (!response.ok) throw new Error();
    if (item?.id !== intent.id || item.version !== 1 || item.body?.id !== intent.id || item.body.kind !== "chart" ||
        typeof item.body.document !== "string" || await digest(intent, item.body.document) !== intent.digest) {
      throw new WorkConflict(mismatch);
    }
    check();
    const receipt = await fetch(url + "/receipt", {
      headers: { ...joinedHeaders(), "X-WildBench-Receipt-Kind": "chart", "X-WildBench-Operation": intent.operationId },
      cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    const result = await receipt.json();
    check();
    if (!receipt.ok || result?.version !== 1 || result.acceptedVersion !== 1) throw new WorkConflict(mismatch);
    return item as Item;
  } catch (error) {
    if (error instanceof WorkConflict) throw error;
    throw new Error(unavailable, { cause: error });
  }
}

// With no input this is a read-only lookup, including after a cold start.
// A user retry supplies the original source and bytes, never just its name.
export function chartCopy(library: string, prior: CopyIntent | undefined,
    input: { source: string; version: number; document: string; templateStyle?: string } | undefined,
    verify: () => void, staged: (intent: CopyIntent) => void, beforeNewMarker?: () => boolean) {
  const source = input?.source ?? prior?.source;
  if (!validId(library) || !validId(source) || (!input && !prior) ||
      (input && (!Number.isSafeInteger(input.version) || input.version < 0)) ||
      (prior && (prior.library !== library || prior.source !== source))) throw new WorkConflict(changed);
  if (!navigator.locks) throw new WorkConflict("浏览器无法协调多标签页副本。请先下载图表 JSON。");
  const name = prefix(library) + source;
  return navigator.locks.request(name, { ifAvailable: true }, async lock => {
    let expected = prior;
    function check() {
      verify();
      if (!lock || joinedHeaders()["X-WildBench-Library"] !== library ||
          JSON.stringify(read(name, library)) !== JSON.stringify(expected)) throw new WorkConflict(changed);
    }
    check();
    const intent = prior ?? { library, source, version: input!.version, id: "custom-" + crypto.randomUUID(),
      operationId: crypto.randomUUID(), digest: "" };
    const document = input && normalizeDocument("chart", input.document);
    if (input && input.templateStyle !== undefined) {
      if (!document || input.version !== 0 || input.templateStyle === "null" ||
          input.templateStyle !== styleKey(readChartDocument(document).appearance.figureStyle)) throw new WorkConflict(changed);
      if (!prior) intent.templateStyle = input.templateStyle;
    }
    if (input && prior && prior.templateStyle !== input.templateStyle) throw new WorkConflict(changed);
    const hash = document && await digest(intent, document);
    if (prior && input && (prior.version !== input.version || prior.digest !== hash)) {
      throw new WorkConflict("当前图表或版本与待核对副本不同，未重提。请先下载当前内容。");
    }
    let saved = prior ? await inspect(intent, check) : null;
    if (!saved) {
      if (!document || !hash) throw new WorkConflict(missing);
      check();
      if (prior) {
        if (prior.version) {
          const res = await fetch(apiPrefix + itemsRoute + "/" + source + "/metadata",
            { headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(8000) });
          const row = await res.json();
          check();
          if (!res.ok || row?.id !== source || row.kind !== "chart" || row.version !== prior.version) {
            throw new WorkConflict("原图已变化，未重提副本。请保留当前图表并核对。");
          }
        }
      } else {
        intent.digest = hash;
        if (JSON.stringify(intent).length > 512 * 1024) throw new WorkConflict(storage);
        // Check after the asynchronous lock delivery and digest, immediately
        // before the first durable marker. Never invalidate a prior receipt.
        if (beforeNewMarker && !beforeNewMarker()) {
          throw new WorkConflict("创建副本前工作库已切换。未建立核对记录，请在目标工作库重新确认。");
        }
        try { localStorage.setItem(name, JSON.stringify(intent)); } catch { throw new WorkConflict(storage); }
        expected = intent;
        check();
      }
      staged(intent);
      check();
      const { id, operationId } = intent;
      const target: Item = { id, version: 0, body: { id, kind: "chart", document } };
      // Transport retries share the token and request. Even a genuine 200 may
      // be a replay of v1 after a peer edit. Always resolve the *current* head.
      try { await workClient.save(target, document, { operationId, verify: check }); }
      catch (error) {
        check();
        if (error instanceof WorkConflict) throw error;
      }
      saved = await inspect(intent, check);
      if (!saved) throw new Error(missing);
    }
    check();
    clear(name);
    return saved;
  });
}

function clear(name: string) {
  try {
    localStorage.removeItem(name);
    if (localStorage.getItem(name) !== null) throw new Error();
  } catch { throw new WorkConflict(storage); }
}

// Explicitly abandon only the selected marker. Never remove a replacement
// from a sibling tab or infer that the server rolled back an earlier save.
export function dismissCopy(library: string, intent: CopyIntent, verify: () => void) {
  if (!navigator.locks || library !== intent.library) throw new WorkConflict(changed);
  const name = key(intent);
  return navigator.locks.request(name, { ifAvailable: true }, lock => {
    verify();
    if (!lock || joinedHeaders()["X-WildBench-Library"] !== library ||
        JSON.stringify(read(name, library)) !== JSON.stringify(intent)) throw new WorkConflict(changed);
    clear(name);
  });
}
