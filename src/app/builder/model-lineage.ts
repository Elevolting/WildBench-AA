import lineageDetails from "./generated/model-lineage-details.json";
import { resolveModelLineage } from "./model-base-publishers";
import type { LineageIdentity, ModelLineageBase } from "../../shared/catalog/model-lineage-types";

export { visibleBasePublishers } from "./model-base-publishers";
export type { ModelLineageBase } from "../../shared/catalog/model-lineage-types";

interface LineageDetails {
  intermediateSources: readonly { repo: string; revision?: string; url?: string }[];
  entries: readonly ({ sourceRepo?: string; hops?: readonly (readonly number[] | null)[] } | null)[];
}

const registry: LineageDetails = lineageDetails;
// The archived row records one base. Pinned publisher cards provide exact edges and merge inputs.
const snapshotUrl = "https://huggingface.co/datasets/open-llm-leaderboard/contents/blob/9c09a7cae43334062a82cb164f2ef255013dafa2/data/train-00000-of-00001.parquet";

function modelCardUrl(repo: string, revision: string): string {
  return `https://huggingface.co/${repo}/blob/${revision}/README.md`;
}

export function modelLineage(model: LineageIdentity): readonly ModelLineageBase[] {
  const lineage = resolveModelLineage(model);
  if (!lineage) return [];
  if (lineage.kind === "company") return lineage.bases;
  const details = registry.entries[lineage.index];
  const sourceUrl = details?.sourceRepo ? modelCardUrl(details.sourceRepo, lineage.revision) : snapshotUrl;
  return lineage.bases.map((base, index) => {
    const hops = details?.hops?.[index];
    return {
      ...base,
      sourceUrl,
      modelUrl: `https://huggingface.co/${base.repo}`,
      ...(hops?.length ? { intermediates: hops.map(position => {
        const hop = registry.intermediateSources[position];
        return { repo: hop.repo, sourceUrl: hop.url ?? (hop.revision ? modelCardUrl(hop.repo, hop.revision) : snapshotUrl) };
      }) } : {}),
    };
  });
}
