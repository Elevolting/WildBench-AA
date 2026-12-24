import { activeWork, singleWrite, type WorkAttempt } from "../../work-attempt";
import { preparePairedPlan } from "../../../../shared/charts/paired-plan";
import { assertProtectedPairedUpdate, pairedChartSteps, type planProtectedPairedChartCreation, readProtectedPairedDocument, serializeProtectedPairedDocument }
  from "../../../../shared/charts/protected-paired-document";
import type { Item } from "../../../../shared/work-items";
import { validId } from "../../../../shared/work-library";

export class NativePairedRefused extends Error {}
export class NativePairedUnconfirmed extends Error {}
type Entry = { id: string; kind: string; version: number; trashed: boolean };
type Receipt = { version: number; acceptedVersion: number };
type ChartWrite = ReturnType<typeof planProtectedPairedChartCreation> | {
  id: string; baseVersion: number; operationId: string; body: { id: string; kind: "chart"; document: string };
};
type Current = () => boolean;
export type NativePairedCopyResult = { id: string; version: 1; headVersion: number };
export type NativePairedCopyInput = {
  library: string; item: Item; left: string; right: string; rows: readonly string[];
};

/** Dedicated transport for same-library reads and single-attempt writes. */
export interface NativePairedPorts {
  currentLibrary: () => string | null;
  directory: (library: string, current: Current) => Promise<readonly Entry[]>;
  readMatrix: (library: string, id: string, current: Current) => Promise<Item>;
  readChart: (library: string, id: string, current: Current) => Promise<Item>;
  receipt: (library: string, id: string, operationId: string, current: Current) => Promise<Receipt | null>;
  submit: (library: string, write: ChartWrite, current: Current) => Promise<void>;
}

function guard(ports: NativePairedPorts, library: string, alive: Current) {
  const current = () => validId(library) && ports.currentLibrary() === library && alive();
  const check = () => {
    if (!current()) throw new NativePairedRefused("工作库、配对作品或本次操作已变化。");
  };
  check();
  return { current, check };
}

function exact(item: Item, id: string, kind: "chart" | "matrix", version: number, document?: string) {
  return item?.id === id && item.body?.id === id && item.body.kind === kind && item.version === version &&
    typeof item.body.document === "string" && (document === undefined || item.body.document === document);
}

async function proveChart(ports: NativePairedPorts, library: string, id: string, alive: Current,
  accept: (item: Item) => boolean, operation?: { id: string; version: number }): Promise<Item> {
  const { current, check } = guard(ports, library, alive);
  const before = activeWork(await ports.directory(library, current), id, "chart");
  check();
  if (!before) throw new NativePairedUnconfirmed("目标不在当前活动目录。");
  const chart = await ports.readChart(library, id, current);
  check();
  if (!exact(chart, id, "chart", before.version) || readProtectedPairedDocument(chart.body.document).privateOrigin.matrix.library !== library ||
      !accept(chart)) throw new NativePairedUnconfirmed("目标的原库、版本或配对正文不符。");
  if (operation) {
    const proof = await ports.receipt(library, id, operation.id, current);
    check();
    if (proof?.acceptedVersion !== operation.version || proof.version !== chart.version) {
      throw new NativePairedUnconfirmed("配对操作凭据未核实，只读核对，不重送。");
    }
  }
  const after = activeWork(await ports.directory(library, current), id, "chart");
  check();
  if (after?.version !== before.version) throw new NativePairedUnconfirmed("目标仍在变动，待只读核实。");
  return chart;
}

export async function prepareNativePairedCopy(input: NativePairedCopyInput, ports: NativePairedPorts, alive: Current):
  Promise<WorkAttempt<NativePairedCopyResult> & { id: string; operationId: string }> {
  const { library, item } = input;
  const { id: sourceId, version: sourceVersion, body } = item;
  const { current, check } = guard(ports, library, alive);
  const changed = "原库、配对矩阵或当前确切版本已变化，重新打开再选择。";
  if (!validId(sourceId) || !Number.isSafeInteger(sourceVersion) || sourceVersion < 1 ||
      body.id !== sourceId || body.kind !== "matrix" || typeof body.document !== "string") throw new NativePairedRefused(changed);
  const sourceRaw = body.document;
  const steps = pairedChartSteps(library, { ...item, body: { ...body }, library, trashed: false },
    { left: input.left, right: input.right, rows: Array.from(input.rows) });
  const write = await preparePairedPlan(steps, check);
  check();
  const { id, operationId } = write;
  const expected = readProtectedPairedDocument(write.body.document);
  async function verify(): Promise<NativePairedCopyResult> {
    try {
      const live = await proveChart(ports, library, id, current, chart => {
        if (chart.version === 1) return chart.body.document === write.body.document;
        assertProtectedPairedUpdate(expected, readProtectedPairedDocument(chart.body.document));
        return true;
      }, { id: operationId, version: 1 });
      return { id, version: 1, headVersion: live.version };
    } catch (issue) {
      throw new NativePairedUnconfirmed("未确认原生配对副本。只读核对，不会再次创建。", { cause: issue });
    }
  }
  return { id, operationId, ...singleWrite(async () => {
    const before = await ports.directory(library, current);
    check();
    if (before.some(row => row.id === id)) return verify(); // never overwrite a collision, existing revision or trash
    if (activeWork(before, sourceId, "matrix")?.version !== sourceVersion) throw new NativePairedRefused(changed);
    const exactSource = await ports.readMatrix(library, sourceId, current);
    check();
    if (!exact(exactSource, sourceId, "matrix", sourceVersion, sourceRaw)) throw new NativePairedRefused(changed);
    const after = await ports.directory(library, current);
    check();
    if (after.some(row => row.id === id)) return verify();
    if (activeWork(after, sourceId, "matrix")?.version !== sourceVersion) throw new NativePairedRefused(changed);
    try { await ports.submit(library, write, current); }
    catch (issue) {
      if (current() && issue instanceof NativePairedRefused) throw issue;
    }
    return verify();
  }, verify) };
}

export function prepareNativePairedEdit(library: string, base: Item, nextText: string, operationId: string,
  ports: NativePairedPorts, alive: Current): WorkAttempt<Item> {
  const { current, check } = guard(ports, library, alive);
  const { id, version } = base;
  if (!validId(id) || !Number.isSafeInteger(version) || version < 1 || version >= Number.MAX_SAFE_INTEGER ||
      !validId(operationId) || operationId.startsWith("studio-paired-chart-v1-") ||
      !exact(base, id, "chart", version)) throw new NativePairedRefused("原生配对作品、版本或操作标识不符。");
  const previous = base.body.document;
  const before = readProtectedPairedDocument(previous), proposed = readProtectedPairedDocument(nextText);
  if (before.privateOrigin.matrix.library !== library || serializeProtectedPairedDocument(before) !== previous) {
    throw new NativePairedRefused("须从原库读回已确认的完整配对版本，未写入。");
  }
  assertProtectedPairedUpdate(before, proposed);
  const document = serializeProtectedPairedDocument(proposed);
  const noop = document === previous, next = noop ? version : version + 1;
  const receipt = !noop ? { id: operationId, version: next } : undefined;
  async function verify() {
    try { return await proveChart(ports, library, id, current, head => exact(head, id, "chart", next, document), receipt); }
    catch (issue) {
      check();
      throw new NativePairedUnconfirmed("未确认此次编辑。保留输入，只读核对，不重发。", { cause: issue });
    }
  }
  return singleWrite(async () => {
    const live = await proveChart(ports, library, id, current, item => exact(item, id, "chart", version, previous) ||
      (!noop && exact(item, id, "chart", next, document)));
    if (noop) return live;
    if (live.version === next) return verify();
    try { await ports.submit(library, { id, operationId, baseVersion: version, body: { id, kind: "chart", document } }, current); }
    catch (issue) {
      if (current() && issue instanceof NativePairedRefused) throw issue;
    }
    return verify();
  }, verify);
}
