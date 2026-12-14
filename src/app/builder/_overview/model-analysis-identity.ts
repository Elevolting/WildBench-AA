import type { RankedModel } from "../../../shared/ranking";
import { splitModelLabel } from "../model-label";

// A ranking row has no catalog-card ID. A name or endpoint match alone
// cannot attach a catalog version to this result. Only report an explicit,
// unambiguous version token in the current row's label, retaining its spelling.
function labeledVersion(name: string): string | null {
  const marker = /(?:^|[\s(（-])(?:(?:version|版本)\s*[:：]?\s*|(?=v\d))(v?\d+(?:\.\d+)*(?:-[a-z\d]+(?:[.-][a-z\d]+)*)?)(?=$|[\s)）])/giu;
  const matches = [...name.matchAll(marker)];
  return matches.length === 1 ? matches[0][1] : null;
}

export function modelAnalysisIdentity(row: Pick<RankedModel, "name" | "endpoint" | "serviceTier">) {
  const { name, effort } = splitModelLabel(row.name);
  return {
    name,
    version: labeledVersion(name),
    endpoint: row.endpoint ?? null,
    effort: effort || null,
    serviceTier: row.serviceTier ?? null,
  };
}
