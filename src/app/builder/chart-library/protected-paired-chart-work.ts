import { intervalChartWorkHeader, pairedNativeChartWorkMode } from "../../../shared/charts/chart-work-document";
import { assertProtectedPairedUpdate, protectedPairedChartOperationPrefix, protectedPairedChartWorkPrefix,
  readProtectedPairedDocument, serializeProtectedPairedDocument } from "../../../shared/charts/protected-paired-document";
import { readProtectedPairedMatrix } from "../../../shared/charts/paired-matrix-copy";
import { apiPrefix } from "../../../shared/import-api";
import { intervalMatrixWorkHeader } from "../../../shared/matrix-interval-work";
import { pairedMatrixWorkMode } from "../../../shared/matrix-paired-work";
import { itemsRoute, type Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { storageDigest } from "../storage-receipts";
import { joinedHeaders } from "../work-session-headers";
import { NativePairedRefused, NativePairedUnconfirmed, prepareNativePairedCopy, prepareNativePairedEdit,
  type NativePairedAttempt, type NativePairedCopyInput, type NativePairedPorts } from "../studio/_matrix/studio-paired-native-actions";

type Current = () => boolean;
type Fetcher = (path: string, init: RequestInit) => Promise<Response>;
const active = (items: Awaited<ReturnType<NativePairedPorts["directory"]>>, id: string) => {
  const found = items.filter(row => row.id === id);
  return found.length === 1 && found[0].kind === "chart" && found[0].trashed === false ? found[0] : undefined;
};

/** Optional UI selector only. It does not authorize opening an ordinary chart. */
export function isNativePairedChartId(id: unknown): id is string {
  return validId(id) && id.startsWith(protectedPairedChartWorkPrefix) && /^[a-f0-9]{64}$/.test(id.slice(protectedPairedChartWorkPrefix.length));
}

export function nativePairedGalleryHref(id: string): string {
  if (!isNativePairedChartId(id)) throw new NativePairedRefused("未核对原生配对图身份。");
  return "/builder/charts?open=" + encodeURIComponent(id) + "&protected=paired";
}

export function decodeNativePairedChart(item: Item, library: string, id: string) {
  if (!isNativePairedChartId(id) || item?.id !== id || item.body?.id !== id || item.body.kind !== "chart" ||
      typeof item.body.document !== "string" || !Number.isSafeInteger(item.version) || item.version < 1 ||
      Object.keys(item.body).length !== 3) throw new NativePairedRefused("未核对原生配对图的身份和保存版本。");
  const document = readProtectedPairedDocument(item.body.document);
  if (document.privateOrigin.matrix.library !== library || document.privateOrigin.originalGallery.library !== library ||
      serializeProtectedPairedDocument(document) !== item.body.document) {
    throw new NativePairedRefused("原生配对来源或完整正文不属于当前原库。");
  }
  return document;
}

/** A dedicated transport, not workClient.save (which has generic retries).
 * Test injection replaces network only, using the same paths and headers. */
export function createNativePairedChartTransport({ fetcher = (path, init) => fetch(path, init),
  sessionHeaders = joinedHeaders, digest = storageDigest }: {
  fetcher?: Fetcher; sessionHeaders?: () => Record<string, string>; digest?: typeof storageDigest;
} = {}) {
  const verified = new WeakMap<Item, { library: string; id: string; version: number; raw: string }>();
  const certify = (library: string, item: Item) => {
    decodeNativePairedChart(item, library, item.id);
    verified.set(item, { library, id: item.id, version: item.version, raw: item.body.document });
    return item;
  };
  const previousWitness = (library: string, item: Item) => {
    const witness = verified.get(item);
    return witness?.library === library && witness.id === item.id && witness.version === item.version && witness.raw === item.body.document;
  };
  const currentLibrary = () => sessionHeaders()["X-WildBench-Library"] ?? null;
  function scope(library: string, current: Current) {
    if (!validId(library) || currentLibrary() !== library || !current()) {
      throw new NativePairedRefused("工作库或当前明确打开的作品已变化。");
    }
  }
  const headPath = (id: string) => itemsRoute + "/" + encodeURIComponent(id);
  function chartPath(id: string) {
    if (!isNativePairedChartId(id)) throw new NativePairedRefused("不是原生受保护配对图。");
    return headPath(id);
  }
  const chartHeader = { [intervalChartWorkHeader]: pairedNativeChartWorkMode };
  function network(library: string, current: Current, path: string, headers: Record<string, string> = {},
    method: "GET" | "PUT" | "POST" = "GET", body?: unknown) {
    scope(library, current);
    const joined = sessionHeaders();
    if (joined["X-WildBench-Library"] !== library) throw new NativePairedRefused("当前工作库已切换。");
    return fetcher(apiPrefix + path, { method, headers: { ...joined, ...headers,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, cache: "no-store",
      signal: AbortSignal.timeout(8000), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  }
  async function readJson(library: string, current: Current, path: string, headers?: Record<string, string>) {
    const response = await network(library, current, path, headers);
    scope(library, current);
    if (!response.ok) throw new NativePairedRefused("不能从当前工作库核对配对数据（" + response.status + "）。");
    const result = await response.json();
    scope(library, current);
    return result;
  }
  async function write(library: string, current: Current, path: string, method: "PUT" | "POST", body: unknown) {
    // Once this call is made, dropped replies, scope changes and a 409 may
    // follow an already committed operation. Those paths never issue a retry.
    const response = await network(library, current, path, chartHeader, method, body);
    if (currentLibrary() !== library || !current()) throw new NativePairedUnconfirmed("工作库已切换，保留本次操作只读核对。");
    if (response.ok) return;
    if ([400, 403, 413, 415, 422].includes(response.status)) throw new NativePairedRefused("服务器拒绝原生配对写入（" + response.status + "）。");
    throw new NativePairedUnconfirmed("尚不能确认原生配对写入。只读核对，不重送。");
  }

  const ports: NativePairedPorts = {
    currentLibrary,
    async directory(library, current) {
      const data = await readJson(library, current, itemsRoute);
      if (!Array.isArray(data?.items) || data.items.some((entry: unknown) => !entry || typeof entry !== "object")) {
        throw new NativePairedRefused("工作库目录回执无效。");
      }
      return data.items;
    },
    async readMatrix(library, id, current) {
      if (!validId(id)) throw new NativePairedRefused("原配对矩阵标识无效。");
      const item: Item = await readJson(library, current, headPath(id), { [intervalMatrixWorkHeader]: pairedMatrixWorkMode });
      if (item.id !== id || item.body?.kind !== "matrix" || item.body.id !== id ||
          typeof item.body.document !== "string" || !Number.isSafeInteger(item.version) || item.version < 1 ||
          readProtectedPairedMatrix(item.body.document).privateOrigin.source.library !== library) {
        throw new NativePairedRefused("不能核对当前原库的配对矩阵。");
      }
      return item;
    },
    async readChart(library, id, current) {
      const item: Item = await readJson(library, current, chartPath(id), chartHeader);
      decodeNativePairedChart(item, library, id);
      return item;
    },
    async receipt(library, id, operationId, current) {
      if (!validId(operationId)) return null;
      const data = await readJson(library, current, chartPath(id) + "/receipt",
        { ...chartHeader, "X-WildBench-Operation": operationId, "X-WildBench-Receipt-Kind": "chart" });
      if (!Number.isSafeInteger(data?.version) || !Number.isSafeInteger(data.acceptedVersion) ||
          data.acceptedVersion < 1 || data.acceptedVersion > data.version) return null;
      return { version: data.version, acceptedVersion: data.acceptedVersion };
    },
    async submit(library, request, current) {
      const { id, body, baseVersion, operationId } = request;
      if (body.id !== id || body.kind !== "chart" || !validId(operationId) || !Number.isSafeInteger(baseVersion) ||
          baseVersion < 0 || baseVersion >= Number.MAX_SAFE_INTEGER ||
          operationId.startsWith(protectedPairedChartOperationPrefix) !== (baseVersion === 0)) {
        throw new NativePairedRefused("原生配对提交身份或版本不符。");
      }
      decodeNativePairedChart({ id, version: baseVersion || 1, body }, library, id);
      await write(library, current, chartPath(id), "PUT", { baseVersion, operationId, body });
    },
    digestExactText: digest,
  };

  async function read(library: string, id: string, current: Current = () => true): Promise<Item> {
    const before = active(await ports.directory(library, current), id);
    if (!before) throw new NativePairedRefused("受保护配对图不在当前原库活动目录。");
    const item = await ports.readChart(library, id, current);
    const after = active(await ports.directory(library, current), id);
    scope(library, current);
    if (item.version !== before.version || item.version !== after?.version) {
      throw new NativePairedRefused("已保存配对图版本正在变化，先重新打开。");
    }
    return certify(library, item);
  }
  function track(library: string, attempt: NativePairedAttempt<Item>): NativePairedAttempt<Item> {
    let pending: Promise<Item> | undefined;
    return { commit: () => pending ??= attempt.commit().then(item => certify(library, item)),
      verify: async () => certify(library, await attempt.verify()) };
  }
  function prepare(library: string, base: Item, next: string, operationId: string, current: Current = () => true) {
    return track(library, prepareNativePairedEdit(library, base, next, operationId, ports, current));
  }
  function prepareUndo(library: string, base: Item, previous: Item, operationId: string, current: Current = () => true): NativePairedAttempt<Item> {
    scope(library, current);
    if (!previousWitness(library, base) || !previousWitness(library, previous) || previous.id !== base.id ||
        previous.version >= base.version || base.version >= Number.MAX_SAFE_INTEGER || !validId(operationId) ||
        operationId.startsWith(protectedPairedChartOperationPrefix)) {
      throw new NativePairedRefused("只能撤销至这一会话在同库已读回的真实历史版本。");
    }
    assertProtectedPairedUpdate(decodeNativePairedChart(base, library, base.id), decodeNativePairedChart(previous, library, base.id));
    const id = base.id, expected = base.version + 1, targetVersion = previous.version, raw = previous.body.document;
    const matches = (item: Item, version: number, document: string) => item.version === version && item.body.document === document;
    async function verify() {
      const head = await read(library, id, current);
      const proof = await ports.receipt(library, id, operationId, current);
      const after = active(await ports.directory(library, current), id);
      if (!matches(head, expected, raw) || after?.version !== expected ||
          proof?.version !== expected || proof.acceptedVersion !== expected) {
        throw new NativePairedUnconfirmed("原生配对撤销尚未核实，只能核对本次回执。");
      }
      return head;
    }
    let submitted: Promise<Item> | undefined;
    return { commit: () => submitted ??= Promise.resolve().then(async () => {
      const live = await read(library, id, current);
      if (matches(live, expected, raw)) return verify();
      if (!matches(live, base.version, base.body.document)) throw new NativePairedRefused("活动配对图已变化，未撤销。");
      const history = await readJson(library, current, chartPath(id) + "/history", chartHeader);
      const versions: unknown[] = Array.isArray(history?.versions) ? history.versions.map((row: { version?: number }) => row?.version) : [];
      if (versions[0] !== base.version || versions.filter(version => version === targetVersion).length !== 1) {
        throw new NativePairedRefused("同库受保护历史未核实，不发撤销请求。");
      }
      const latest = await read(library, id, current);
      if (!matches(latest, base.version, base.body.document)) throw new NativePairedRefused("活动配对图已变化，未撤销。");
      try { await write(library, current, chartPath(id) + "/recover", "POST", { baseVersion: base.version, targetVersion, operationId }); }
      catch (error) { if (error instanceof NativePairedRefused) throw error; }
      return verify();
    }), verify };
  }
  return { read, prepare, prepareUndo, prepareCopy: (input: NativePairedCopyInput, current = () => true) => prepareNativePairedCopy(input, ports, current) };
}

const browserTransport = createNativePairedChartTransport();
export const readProtectedNativePairedChart = browserTransport.read;
export const prepareProtectedNativePairedChart = browserTransport.prepare;
export const prepareProtectedNativePairedChartUndo = browserTransport.prepareUndo;
export const prepareStudioNativePairedCopy = browserTransport.prepareCopy;
