import type { Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { joinedDirectory } from "../joined-item";
import { WorkConflict, workClient } from "../studio/work-client";
import { activeWork, singleWrite, type WorkAttempt } from "../work-attempt";
import { joinedHeaders, pinWorkVisit } from "../work-session-headers";

type Source = Readonly<{ library: string; id: string; version: number; raw: string }>;
type Identity = { id: string; operationId: string };
export type GalleryCopy<T> = WorkAttempt<T> & Identity;
export type CopyReceipt = { id: string; version: number };

export function gallerySource(library: string, item: Item): Source {
  const { id, version, body } = item;
  if (body.id !== id || body.kind !== "chart") throw new WorkConflict("只能从原库的已保存图表创建副本。");
  return { library, id, version, raw: body.document };
}

/** A write belongs to a single visit. A later explicit read may reconcile it in the original library. */
export function watchGallerySource(source: Source, stillCurrent: () => boolean, changed: WorkConflict) {
  const { library, id, version, raw } = source;
  if (!validId(library) || !validId(id) || typeof raw !== "string" ||
      !Number.isSafeInteger(version) || version < 1) throw changed;
  const visit = pinWorkVisit(library);
  const current = () => joinedHeaders()["X-WildBench-Library"] === library && stillCurrent();
  const check = () => {
    if (!current()) throw changed;
    visit();
  };
  check();
  return { source, current, check, changed };
}

type Creation<T> = Identity & {
  document: string;
  submit(library: string, item: Item, operationId: string, current: () => boolean): Promise<void>;
  prove(library: string, id: string, current: () => boolean, accept: (item: Item) => boolean,
    receipt: { acceptedVersion: number; operationId: string }): Promise<Item>;
  assertEdit(document: string): void;
  Refused: typeof WorkConflict;
  unconfirmed(options: ErrorOptions): WorkConflict;
  receipt(version: number): T;
};

/** Reuse an existing target only with its creation receipt and unchanged source bindings.
 * The server rechecks the live source in the first write transaction. */
export function galleryMatrixCopy<T>(scope: ReturnType<typeof watchGallerySource>, plan: Creation<T>): GalleryCopy<T> {
  const { source, current, check, changed } = scope;
  const { library, version } = source;
  const { id, operationId, document } = plan;
  check();
  if (id === source.id) throw new WorkConflict("副本与原图标识冲突，未写入。");

  async function verify() {
    try {
      const head = await plan.prove(library, id, current, item => {
        if (item.version === 1) return item.body.document === document;
        plan.assertEdit(item.body.document);
        return true;
      }, { acceptedVersion: 1, operationId });
      return plan.receipt(head.version);
    } catch (cause) {
      throw plan.unconfirmed({ cause });
    }
  }

  async function alreadyCreated() {
    const rows = await joinedDirectory();
    check();
    if (rows.some(row => row.id === id)) return true;
    if (activeWork(rows, source.id, "chart")?.version !== version) throw changed;
    return false;
  }

  return { id, operationId, ...singleWrite(async () => {
    check();
    if (await alreadyCreated()) return verify();
    const live = await workClient.read(source.id);
    check();
    if (live?.id !== source.id || live.body?.id !== source.id || live.body.kind !== "chart" ||
        live.version !== version || live.body.document !== source.raw) throw changed;
    if (await alreadyCreated()) return verify();
    check();
    try {
      await plan.submit(library, { id, version: 0, body: { id, kind: "matrix", document } }, operationId, current);
    } catch (issue) {
      if (current() && issue instanceof plan.Refused) throw issue;
      // A lost reply can follow a successful PUT. Only the read-only proof may settle it.
    }
    return verify();
  }, verify) };
}
