import { readDocumentJson, sameDocumentValue, type JsonValue } from "./document-json";
import { readIntervalMatrixCodec, serializeIntervalMatrixCodec, type IntervalMatrixCodec } from "./matrix-document";
import { defaultMatrixPresentation } from "./matrix-presentation";
import type { MetricRow } from "./charts/chart-spec";

export const intervalMatrixWorkHeader = "X-WildBench-Matrix-Work";
export const intervalMatrixWorkMode = "interval-v3";

/** Treat a mismatched version/metadata claim as a candidate too, so strict reading can refuse it. */
export function isIntervalMatrixWorkEnvelope(raw: JsonValue): boolean {
  return raw !== null && typeof raw === "object" && !Array.isArray(raw) &&
    (raw.version === 3 || Object.hasOwn(raw, "intervalTransfer"));
}

export function isIntervalMatrixWorkText(text: unknown): boolean {
  if (typeof text !== "string") return false;
  try {
    return isIntervalMatrixWorkEnvelope(readDocumentJson(text));
  } catch {
    return false; // Ordinary invalid files still reach the ordinary validator.
  }
}

/** Only the private work path accepts v3; this is not an ordinary import or publish reader. */
export function readIntervalMatrixWorkDocument(text: string): IntervalMatrixCodec {
  return readIntervalMatrixCodec(text);
}

/** Canonical full private work document. Only cosmetic defaults may be added to a compact draft. */
export function writeIntervalMatrixWorkDocument(payload: IntervalMatrixCodec): string {
  const draft = payload.draft;
  return serializeIntervalMatrixCodec({ ...payload, draft: { ...draft,
    presentation: draft.presentation ?? defaultMatrixPresentation("table"),
    artwork: draft.artwork ?? { logos: [], entries: [] },
  } }, true);
}

export function normalizeIntervalMatrixWorkDocument(text: string): string {
  return writeIntervalMatrixWorkDocument(readIntervalMatrixWorkDocument(text));
}

export class IntervalMatrixWorkConflict extends Error {}

function originalRow(row: MetricRow) {
  return [row.name, row.provider, row.group, row.sourceObservation, row.publicApi, row.galleryRowId];
}

/** Freeze the supplied structural origin, not an authenticated source work. */
export function assertIntervalMatrixWorkUnchanged(before: IntervalMatrixCodec | undefined, after: IntervalMatrixCodec | undefined): void {
  if (!before && !after) return;
  if (!before || !after) throw new IntervalMatrixWorkConflict("已有矩阵不能被改成区间保护格式，也不能移除区间保护；请新建独立作品。");
  if (!sameDocumentValue(before.intervalTransfer, after.intervalTransfer)) {
    throw new IntervalMatrixWorkConflict("不能更换区间原指标、列角色或稳定行绑定的原名次区间。");
  }
  const old = before.draft, next = after.draft;
  const beforeIds = old.rowIds, afterIds = next.rowIds;
  if (!beforeIds || !afterIds || beforeIds.length !== afterIds.length) {
    throw new IntervalMatrixWorkConflict("不能删除或替换带原名次区间的来源记录。");
  }
  const originals = new Map(beforeIds.map((id, i) => [id, originalRow(old.spec.rows[i])]));
  if (afterIds.some((id, i) => !sameDocumentValue(originals.get(id), originalRow(next.spec.rows[i])))) {
    throw new IntervalMatrixWorkConflict("来源记录原名、厂商、组别、序号或身份不能改绑。");
  }
  const originalAttribution = (draft: IntervalMatrixCodec["draft"]) =>
    [draft.spec.description, draft.spec.source, draft.spec.referenceUrl];
  if (!sameDocumentValue(originalAttribution(old), originalAttribution(next))) {
    throw new IntervalMatrixWorkConflict("不能用现有区间作品覆盖原作者说明或图表出处。");
  }
}
