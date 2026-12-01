import historicalLineage from "./historical-model-lineage-data.json";
import { companyPosttrainedLineage } from "./company-posttrained-models";
import { historicalPublisherMark } from "./historical-publisher-marks";
import { splitModelLabel } from "./model-label";
import type { ModelCardDetails, ModelIdentity, ModelPreset } from "./model-preset-entries";
import { findCatalogProvider } from "./provider-catalog";

export interface ModelLineageBase {
  repo: string;
  publisher: string;
  sourceUrl: string;
  modelUrl: string;
  intermediates?: readonly { repo: string; sourceUrl: string }[];
}

interface ModelLineageEntry {
  revision: string;
  sourceRepo?: string;
  bases: readonly {
    base: number;
    hops?: readonly number[];
  }[];
}

interface ModelLineageStore {
  baseRepos: readonly string[];
  intermediateSources: readonly { repo: string; revision?: string; url?: string }[];
  entries: Readonly<Record<string, ModelLineageEntry>>;
}

interface LineageIdentity extends ModelIdentity {
  id?: string;
  references?: ModelPreset["references"];
  details?: ModelCardDetails;
}

const registry: ModelLineageStore = historicalLineage;
const history = new Map(Object.entries(registry.entries));
// The archived row records one base. Pinned publisher cards provide exact edges and merge inputs.
const snapshotUrl = "https://huggingface.co/datasets/open-llm-leaderboard/contents/blob/9c09a7cae43334062a82cb164f2ef255013dafa2/data/train-00000-of-00001.parquet";
const hubRepoPath = /^https:\/\/huggingface\.co\/([^/?#]+\/[^/?#]+)(?:\/(?:tree|blob)\/([a-f0-9]{40})(?=\/|\?|#|$)|\/|\?|#|$)/i;
const historicalIdPrefix = "historical-hf:";

function modelCardUrl(repo: string, revision: string): string {
  return `https://huggingface.co/${repo}/blob/${revision}/README.md`;
}

export function modelLineage(model: LineageIdentity): readonly ModelLineageBase[] {
  const companyLineage = companyPosttrainedLineage(model);
  if (companyLineage.length) return companyLineage;
  const historical = model.references?.historical;
  const explicitId = historical?.id ?? model.id;
  const source = hubRepoPath.exec(historical?.details?.sourceUrl ?? model.details?.sourceUrl ?? "");
  const explicitRepo = explicitId?.startsWith(historicalIdPrefix)
    ? explicitId.slice(historicalIdPrefix.length)
    : source?.[1];
  const provider = model.provider.trim();
  const name = model.name.trim();
  const lineage = explicitRepo
    ? history.get(explicitRepo.toLowerCase())
    : history.get(`${provider}/${name}`.toLowerCase())
      ?? history.get(`${provider}/${splitModelLabel(name).name}`.toLowerCase());
  if (!lineage || (source?.[2] && source[2].toLowerCase() !== lineage.revision)) return [];

  return lineage.bases.map(base => {
    const baseRepo = registry.baseRepos[base.base];
    const [provider, name] = baseRepo.split("/");
    const brand = historicalPublisherMark({ provider, name });
    const publisher = findCatalogProvider(provider)?.name ?? (brand && !brand.sourceOnly ? brand.mark : provider);
    return {
      repo: baseRepo,
      publisher,
      sourceUrl: lineage.sourceRepo ? modelCardUrl(lineage.sourceRepo, lineage.revision) : snapshotUrl,
      modelUrl: `https://huggingface.co/${baseRepo}`,
      ...(base.hops?.length ? { intermediates: base.hops.map(index => {
        const hop = registry.intermediateSources[index];
        return { repo: hop.repo, sourceUrl: hop.url ?? (hop.revision ? modelCardUrl(hop.repo, hop.revision) : snapshotUrl) };
      }) } : {}),
    };
  });
}
