import { assertProtectedLinkedUpdate, readProtectedLinkedDocument, serializeProtectedLinkedDocument,
  type ProtectedLinkedDocument } from "../../../shared/charts/protected-linked-document";
import { linkedCoordinateValue, type LinkedCoordinate } from "../studio/_matrix/studio-linked-edit-draft";

const coordinates = ["x", "y"] as const;
export type LinkedPointInputs = ReadonlyMap<string, Partial<Record<LinkedCoordinate, string>>>;

type InputsResult = { kind: "invalid"; message: string } | { kind: "unchanged" } | { kind: "ready"; wire: string };
type SaveResult = Exclude<InputsResult, { kind: "ready" }> | { kind: "confirmed" } | { kind: "unconfirmed" } | { kind: "busy" };

export function linkedGalleryCoordinateIssue(text: string, axis: ProtectedLinkedDocument["document"]["x"]): string {
  try { linkedCoordinateValue(text, axis); return ""; }
  catch (issue) { return issue instanceof Error ? issue.message : String(issue); }
}

/** Match the actual native renderer: explicit numeric order inside ordered
 * groups; otherwise original observations, not current X/Y or point array order. */
export function protectedLinkedEditGroups(document: ProtectedLinkedDocument) {
  const points = new Map(document.document.points.map(point => [point.targetPointId, point]));
  type Point = ProtectedLinkedDocument["privateOrigin"]["rows"][number] & { x: number; y: number };
  const groups = new Map<string, Point[]>();
  for (const origin of [...document.privateOrigin.rows].sort((a, b) => a.sourceObservation - b.sourceObservation)) {
    const point = points.get(origin.targetPointId);
    if (!point) throw new TypeError("目标档位缺少对应原始记录。");
    const row = { ...origin, x: point.x, y: point.y };
    const group = groups.get(origin.series);
    if (group) group.push(row); else groups.set(origin.series, [row]);
  }
  return [...groups.entries()].map(([name, rows]) => {
    const explicitOrder = rows.every(row => row.order !== null);
    return { name, explicitOrder, points: explicitOrder ? [...rows].sort((a, b) => a.order! - b.order!) : rows };
  });
}

/** Compute one full protected document, bound to the acknowledged before image.
 * A coordinate edit has no representation for deleting a point or changing proof. */
export function prepareProtectedLinkedEdit(initial: string, inputs: LinkedPointInputs): InputsResult {
  try {
    const original = readProtectedLinkedDocument(initial);
    const points = new Map(original.document.points.map(point => [point.targetPointId, point]));
    const updates = new Map<string, { x: number; y: number }>();
    for (const [targetPointId, values] of inputs) {
      const point = points.get(targetPointId);
      if (!point || !values || typeof values !== "object" || Array.isArray(values) ||
          Object.keys(values).some(key => key !== "x" && key !== "y")) {
        throw new TypeError("原档位或数值角色不匹配；只能按稳定标识改 X/Y。");
      }
      const next = { x: point.x, y: point.y };
      for (const axis of coordinates) {
        if (!Object.hasOwn(values, axis)) continue;
        const value = values[axis];
        if (typeof value !== "string") throw new TypeError("仅接受按原单位填写的数值。");
        next[axis] = linkedCoordinateValue(value, original.document[axis]);
      }
      if (next.x !== point.x || next.y !== point.y) updates.set(targetPointId, next);
    }
    if (!updates.size) return { kind: "unchanged" };
    const next: ProtectedLinkedDocument = { ...original, document: { ...original.document,
      points: original.document.points.map(point => {
        const update = updates.get(point.targetPointId);
        return update ? { ...point, ...update } : point;
      }),
    } };
    assertProtectedLinkedUpdate(original, next);
    return { kind: "ready", wire: serializeProtectedLinkedDocument(next) };
  } catch (issue) {
    return { kind: "invalid", message: issue instanceof Error ? issue.message : String(issue) };
  }
}

/** One in-flight application regardless of React batching. Closing while this
 * gate is busy does nothing; definite or uncertain failure leaves input alone. */
export function createProtectedLinkedSaveGate() {
  let active = false;
  return {
    busy: () => active,
    async apply(before: string, edits: LinkedPointInputs, save: (wire: string) => Promise<boolean>): Promise<SaveResult> {
      if (active) return { kind: "busy" };
      const result = prepareProtectedLinkedEdit(before, edits);
      if (result.kind !== "ready") return result;
      active = true;
      try { return await save(result.wire) ? { kind: "confirmed" } : { kind: "unconfirmed" }; }
      finally { active = false; }
    },
  };
}
