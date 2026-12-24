import type { CalibrationChoice } from "../../../shared/charts/calibration-snapshot-source";
import type { QuarterChoice } from "../../../shared/charts/quarter-snapshot-source";
import type { Item } from "../../../shared/work-items";
import { validId, type WorkSummary } from "../../../shared/work-library";
import { joinedDirectory } from "../joined-item";
import { storageDigest } from "../storage-receipts";
import { submitObservation, type Observation, type observationWork } from "../studio/_matrix/observation-work";
import { WorkConflict, workClient } from "../studio/work-client";
import { pinWorkDestination } from "../work-session-headers";

type Choice = CalibrationChoice | QuarterChoice;
type Current = () => boolean;
type Source = { library: string; id: string; version: number; rawSha256: string };
export type GallerySelection<C extends Choice> = { library: string; item: Item; choice: C };

interface CopyProtocol<S extends Observation, C extends Choice> {
  work: ReturnType<typeof observationWork<S>>;
  readChoice: (choice: { mode: C["mode"]; firstObservations: number[] }) => C;
  sourceBytes: (document: string) => Uint8Array;
  snapshot: (document: string, source: Source, choice: C) => S;
  targetInput: (document: string) => string;
  tokens: (digest: string | null) => { id: string; operationId: string };
  Unconfirmed: typeof WorkConflict;
}

function active(rows: WorkSummary[], id: string, version: number, kind: "matrix" | "chart") {
  const matched = rows.filter(row => row.id === id);
  return matched.length === 1 && matched[0].version === version && matched[0].kind === kind && matched[0].trashed === false;
}

export function observationCopy<S extends Observation, C extends Choice>(protocol: CopyProtocol<S, C>) {
  const { work, Unconfirmed } = protocol;
  const changed = "原" + work.label + "作品、工作库连接或已确认的选择范围已变化，请回原图核对。";

  async function prepare({ library, item, choice }: GallerySelection<C>, stillCurrent: Current) {
    const { id, version, body } = item;
    const raw = body.document;
    const visit = pinWorkDestination(library);
    const current = () => visit() && stillCurrent();
    const check = () => { if (!current()) throw new WorkConflict(changed); };
    if (!validId(library) || !validId(id) || body.id !== id || body.kind !== "chart" ||
        !Number.isSafeInteger(version) || version < 1 || typeof raw !== "string") throw new WorkConflict(changed);
    check();
    const selected = protocol.readChoice({
      mode: choice.mode, firstObservations: [...choice.firstObservations].sort((a, b) => a - b),
    });
    protocol.sourceBytes(raw);
    const rawSha256 = await storageDigest(raw);
    check();
    if (!rawSha256) throw new WorkConflict("无法取得原" + work.label + "图的 UTF-8 字节证明。");
    const initial = protocol.snapshot(raw, { library, id, version, rawSha256 }, selected);
    const document = work.serialize(initial);
    const { id: target, operationId } = protocol.tokens(await storageDigest(protocol.targetInput(document)));
    check();

    // The creation receipt belongs to v1. Preserve later edits only if the original capture and scope still match.
    async function verify() {
      try {
        const saved = await work.read(library, target, current);
        check();
        if (saved.version === 1 && saved.body.document !== document) throw new WorkConflict("副本首版与所选原图不符。");
        work.assertUpdate(initial, work.parse(saved.body.document));
        if (!await work.receipt(library, target, saved.version, 1, operationId, current)) throw new WorkConflict("缺少副本首版回执。");
        check();
        const latest = await joinedDirectory();
        check();
        if (!active(latest, target, saved.version, "matrix")) throw new WorkConflict("副本已变化或移入回收站。");
        return { id: target, version: saved.version, preservedEdits: saved.version > 1 };
      } catch (error) {
        throw new Unconfirmed(`未能核实${work.label}副本（记录 ${target.slice(-8)}）。请只读核对本次操作，不会自动另建。`, { cause: error });
      }
    }
    return { library, id, version, raw, target, operationId, document, check, current, verify };
  }

  async function create(selection: GallerySelection<C>, stillCurrent: Current) {
    const copy = await prepare(selection, stillCurrent);
    const { library, id, version, raw, target, operationId, document, check, current } = copy;
    check();
    const before = await joinedDirectory();
    check();
    if (before.some(row => row.id === target)) return copy.verify();
    if (target === id || !active(before, id, version, "chart")) throw new WorkConflict(changed);
    const head = await workClient.read(id);
    check();
    if (head?.id !== id || head.body?.id !== id || head.body.kind !== "chart" ||
        head.version !== version || head.body.document !== raw) throw new WorkConflict(changed);
    const latest = await joinedDirectory();
    check();
    if (latest.some(row => row.id === target)) return copy.verify();
    if (!active(latest, id, version, "chart")) throw new WorkConflict(changed);
    return submitObservation(
      () => work.submit(library, { id: target, version: 0, body: { id: target, kind: "matrix", document } }, operationId, current),
      copy.verify, error => current() && error instanceof work.Refused, Unconfirmed,
    );
  }

  async function verify(selection: GallerySelection<C>, stillCurrent: Current) {
    return (await prepare(selection, stillCurrent)).verify();
  }
  return { create, verify };
}
