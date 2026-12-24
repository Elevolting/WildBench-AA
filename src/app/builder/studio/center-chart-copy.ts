import { textDigest } from "../../../shared/document-digest";
import { itemsRoute, normalizeDocument, type Item } from "../../../shared/work-items";
import { validId, type WorkSummary } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import { workClient, WorkConflict, request } from "./work-client";
import { inspectCreatedItem, withWorkIntent, type IntentOperation } from "./work-intent";
import { verifyCopyDirectory } from "./work-draft-copy";
import { centerDocument, namedDocument } from "./center-entry-inputs";

// Studio copies a published-to-library revision with a new title. Chart Library
// can instead fork local edits; never adopt or clear the other surface's intent.
export type CenterChartInput = { item: Item; title: string };
type Origin = { source: string; version: number; action?: "create" | "import" };
type Intent = Origin & { library: string; id: string; operationId: string; digest: string };
export type ChartCreateInput = Required<Origin> & { body: Item["body"] };
export type ChartCreateIntent = Required<Intent>;

// Old copies keep their own six-field marker and digest. A new chart or
// portable import must not settle (or dismiss) a pending copy, or vice versa.
type Scope = "copy" | "create";
const key = (library: string, scope: Scope) => "wildbench.center-chart-" + scope + ".v1." + library;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const changed = "工作库或图表创建记录已变化，请回原库核对。";
const storage = "无法核对图表创建记录，请检查浏览器存储权限与余量。";
const mismatch = "图表已变化、移入回收站或与操作不符，请核对原工作库。";
const different = "操作、来源、版本、标题或内容与待核对图表不同，未重提。";
const missing = "未查到图表副本，请选中原图和版本，用相同名称重试复制。";

function validOrigin(scope: Scope, origin: Origin) {
  if (scope === "create" && origin.action === "create") return origin.source === "" && origin.version === 0;
  return (scope === "copy" ? !("action" in origin) : origin.action === "import") &&
    validId(origin.source) && Number.isSafeInteger(origin.version) && origin.version > 0;
}

function read(library: string, scope: Scope): Intent | undefined {
  try {
    const raw = localStorage.getItem(key(library, scope));
    if (raw === null) return;
    if (raw.length > 1024) throw new Error();
    const i: Intent = JSON.parse(raw);
    if (i.library === library && validOrigin(scope, i) &&
        validId(i.id) && uuid.test(i.id) && i.id !== i.source && validId(i.operationId) &&
        uuid.test(i.operationId) && i.operationId !== i.id && typeof i.digest === "string" &&
        /^[a-f0-9]{64}$/.test(i.digest) && Object.keys(i).length === (scope === "create" ? 7 : 6) &&
        JSON.stringify(i) === raw) return i;
  } catch { /* Inaccessible and malformed are not empty. */ }
  throw new WorkConflict(storage);
}

function pending(library: string, scope: Scope): { intent?: Intent; issue: string } {
  if (!validId(library) || joinedHeaders()["X-WildBench-Library"] !== library) return { issue: "" };
  try { return { intent: read(library, scope), issue: "" }; }
  catch { return { issue: storage }; }
}

export function pendingCenterChart(library: string) {
  return pending(library, "copy");
}

export function pendingChartCreate(library: string): { intent?: ChartCreateIntent; issue: string } {
  const { intent, issue } = pending(library, "create");
  return { intent: intent?.action ? { ...intent, action: intent.action } : undefined, issue };
}

type Check = () => void;
type Apply = (saved: Item, items: WorkSummary[]) => void;
async function locked<T>(scope: Scope, library: string, prior: Intent | undefined, verify: Check,
    run: IntentOperation<Intent, T>) {
  return withWorkIntent({
    library, key: key(library, scope), prior, read: () => read(library, scope), verify, changed, storage,
    unsupported: "浏览器无法协调多标签页创建图表。",
  }, run);
}

function digest({ library, source, version, id, operationId, action }: Intent, body: Item["body"]) {
  return textDigest(JSON.stringify([library, ...(action ? [action] : []), source, version, id, operationId, body]));
}

async function inspect(intent: Intent, check: Check) {
  try {
    const item = await inspectCreatedItem(intent, "chart", body => digest(intent, body), check, mismatch);
    if (!item) {
      const { items } = await request<{ items: WorkSummary[] }>(itemsRoute);
      check();
      if (!Array.isArray(items) || items.some(row => !validId(row?.id) || row.id === intent.id)) throw new WorkConflict(mismatch);
    }
    return item;
  } catch (error) {
    if (error instanceof WorkConflict) throw error;
    throw new WorkConflict("未能核实图表，请稍后只读核对。", { cause: error });
  }
}

// Omitting input is GET-only. A missing receipt alone never authorizes a retry.
function commit(scope: Scope, library: string, prior: Intent | undefined,
    input: (Origin & { body: Item["body"] }) | undefined, verify: Check, apply: Apply) {
  return locked(scope, library, prior, verify, async (check, stage) => {
    if (!input && !prior) throw new WorkConflict(changed);
    if (input && (!validOrigin(scope, input) || input.body.kind !== "chart" || input.body.id !== input.source ||
        (prior && (input.action !== prior.action || input.source !== prior.source || input.version !== prior.version)))) {
      throw new WorkConflict(different);
    }
    const intent = prior ?? { library, source: input!.source, version: input!.version,
      ...(input!.action && { action: input!.action }),
      id: crypto.randomUUID(), operationId: crypto.randomUUID(), digest: "" };
    const { id, operationId } = intent;
    let target: Item | undefined;
    if (input) {
      const document = input.body.document;
      target = { id, version: 0, body: { ...input.body, id } };
      // Hash the exact normalized envelope sent by save(), without storing
      // the title or chart. Each path normalizes the original text just once.
      const hash = await digest(intent, { ...target.body, document: normalizeDocument("chart", document) });
      if (prior && hash !== prior.digest) throw new WorkConflict(different);
      if (!prior) intent.digest = hash;
    }
    let saved = prior ? await inspect(intent, check) : null;
    if (!saved) {
      const absent = scope === "copy" ? missing : "未查到新图表，请用原名称从模板新建或重选原文件重试。";
      if (!target) throw new WorkConflict(absent);
      check();
      // Portable imports are self-contained, even if another work in this
      // library happens to have the source ID. Only a copy reads a local source.
      if (scope === "copy") {
        const row = await request<WorkSummary>(itemsRoute + "/" + intent.source + "/metadata");
        check();
        if (row?.id !== intent.source || row.kind !== "chart" || row.version !== intent.version) {
          throw new WorkConflict("原图已变化，请刷新后重新核对。");
        }
      }
      if (!prior) stage(intent);
      try { await workClient.save(target, target.body.document, { operationId, verify: check }); }
      catch (error) {
        check();
        if (error instanceof WorkConflict) throw error;
      }
      saved = await inspect(intent, check);
      if (!saved) throw new WorkConflict(absent);
    }
    // A 200 alone is not adoption. Hold the marker through the exact final
    // listing and never fall back to another editor, even after peer updates.
    check();
    const result = await workClient.directory(id, "exact");
    check();
    verifyCopyDirectory(library, saved, result);
    if (result.current?.version !== 1 || JSON.stringify(result.current.body) !== JSON.stringify(saved.body)) {
      throw new WorkConflict(mismatch);
    }
    apply(saved, result.items);
    return saved;
  });
}

export async function copyCenterChart(library: string, prior: Intent | undefined, input: CenterChartInput | undefined,
    verify: Check, apply: Apply) {
  if (!input) return commit("copy", library, prior, undefined, verify, apply);
  const { id: source, version, body } = input.item;
  const document = namedDocument("chart", centerDocument(body.document), input.title);
  const copy = { source, version, body: { ...body, document } };
  return commit("copy", library, prior, copy, verify, apply);
}

export function dismissCenterChart(library: string, prior: Intent, verify: Check) {
  return locked("copy", library, prior, verify, async () => {});
}

export function commitChartCreate(library: string, prior: ChartCreateIntent | undefined, input: ChartCreateInput | undefined,
    verify: Check, apply: Apply) {
  return commit("create", library, prior, input, verify, apply);
}

export function dismissChartCreate(library: string, prior: ChartCreateIntent, verify: Check) {
  return locked("create", library, prior, verify, async () => {});
}
