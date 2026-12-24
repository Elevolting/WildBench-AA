import { validId } from "../work-library";
import { assertNewProtectedChartWork } from "./chart-work-document";
import { assertProtectedIntervalUpdate, readProtectedIntervalDocument } from "./protected-interval-document";

type Revision = Readonly<{
  id: string;
  version: number;
  body: Readonly<{ id: string; kind: string; document: string }>;
}>;

declare const restoreAccess: unique symbol;
export type VerifiedIntervalRestore = Readonly<{
  originalLibrary: string;
  restoredLibrary: string;
  targetId: string;
  verifiedVersion: number;
  [restoreAccess]: true;
}>;

interface RestoredIntervalEvidence {
  /** Supplied by the explicitly authorized whole-library restore, never its imported chart or request JSON. */
  originalLibrary: string;
  restoredLibrary: string;
  /** All of these revision records must come from the same verified backup.
   * Source is the pinned historical revision, not the active source head.
   * Chart history is complete, in ascending SQLite revision order.
   */
  sourceRevision: Revision;
  targetHistory: readonly Revision[];
  targetHead: Revision;
}

// A deserialized copy of a proof is not authorization. Keep the exact cold
// head bytes server-side, out of portable charts, client replies and logs.
const issued = new WeakMap<VerifiedIntervalRestore, string>();

function revision(item: Revision | undefined, id: string, version: number, kind: "chart" | "matrix"): item is Revision {
  return !!item && validId(item.id) && Number.isSafeInteger(version) && version > 0 && item.version === version &&
    item.id === id && item.body?.id === id && item.body.kind === kind && typeof item.body.document === "string";
}

/** Pure proof for a trusted, explicitly authorized whole-library restore.
 * No production entry uses this proof yet. It cannot authenticate which file
 * supplied the records or grant admission to a work library; the caller must.
 */
export function verifyProtectedIntervalRestore(evidence: RestoredIntervalEvidence): VerifiedIntervalRestore {
  const { originalLibrary, restoredLibrary, sourceRevision, targetHistory, targetHead } = evidence;
  if (!validId(originalLibrary) || !validId(restoredLibrary) || originalLibrary === restoredLibrary ||
      !revision(targetHead, targetHead?.id, targetHead?.version, "chart") ||
      !Array.isArray(targetHistory) || targetHistory.length !== targetHead.version) {
    throw new TypeError("须核准旧库和新库，且目标区间历史须完整从 v1 到已确认版本。");
  }

  const first = targetHistory[0];
  if (!revision(first, targetHead.id, 1, "chart")) {
    throw new TypeError("缺少指定区间作品的原始 v1，不能证明恢复。");
  }
  const anchor = readProtectedIntervalDocument(first.body.document);
  const source = anchor.privateOrigin.source;
  if (source.library !== originalLibrary || source.id === targetHead.id ||
      !revision(sourceRevision, source.id, source.version, "matrix")) {
    throw new TypeError("备份未提供该原库中指定 ID 与原始版本的矩阵。");
  }
  // v1 must match all original row/column bindings and values. Comparing
  // the current target against source values would undo ordinary user edits.
  assertNewProtectedChartWork(anchor, originalLibrary, sourceRevision);

  for (let i = 1; i < targetHistory.length; i++) {
    const candidate = targetHistory[i] as Revision | undefined;
    if (!revision(candidate, targetHead.id, i + 1, "chart")) {
      throw new TypeError("指定作品的区间历史断链、重复或身份不相符。");
    }
    assertProtectedIntervalUpdate(anchor, readProtectedIntervalDocument(candidate.body.document));
  }
  if (targetHistory.at(-1)?.body.document !== targetHead.body.document) {
    throw new TypeError("所示区间版本与核准历史中的最后一版正文不一致。");
  }

  const proof = Object.freeze({
    originalLibrary, restoredLibrary, targetId: targetHead.id, verifiedVersion: targetHead.version,
  }) as VerifiedIntervalRestore;
  issued.set(proof, targetHead.body.document);
  return proof;
}

/** Evaluate the existing protected work before special GET/PUT or undo.
 * Same-library uses no restore proof. Cross-library must have the exact
 * issued proof for the acknowledged before-image. Write/CAS and immutable
 * origin checks are still required; a new head needs a newly verified proof.
 */
export function canAccessProtectedIntervalRevision(joinedLibrary: string, head: Revision, proof?: VerifiedIntervalRestore): boolean {
  if (!validId(joinedLibrary) || !revision(head, head?.id, head?.version, "chart")) return false;
  try {
    const source = readProtectedIntervalDocument(head.body.document).privateOrigin.source;
    if (source.library === joinedLibrary) return true;
    return !!proof && proof.originalLibrary === source.library && proof.restoredLibrary === joinedLibrary &&
      proof.targetId === head.id && proof.verifiedVersion === head.version && issued.get(proof) === head.body.document;
  } catch { return false; }
}
