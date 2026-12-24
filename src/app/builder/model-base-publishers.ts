import { catalogPublisherLabel } from "../../shared/catalog/catalog-display-name";
import { companyPosttrainedLineage } from "../../shared/catalog/company-posttrained-models";
import catalogIndex from "./generated/catalog-index.json";
import { historicalPublisherMark } from "./historical-publisher-marks";
import { splitModelLabel } from "../../shared/catalog/model-label";
import type { LineageIdentity, ModelLineageBase } from "../../shared/catalog/model-lineage-types";
import { findCatalogProvider } from "../../shared/catalog/provider-catalog";

type PublisherBase = Pick<ModelLineageBase, "repo" | "publisher">;
type Lineage = { kind: "company"; bases: readonly ModelLineageBase[] } |
  { kind: "historical"; index: number; revision: string; bases: readonly PublisherBase[] };

const { historicalRepos, lineage } = catalogIndex;
// A repository without a recorded base must not shadow its effort-free name.
const history = new Map(historicalRepos.flatMap((repo, index) => lineage.entries[index] ? [[repo, index] as const] : []));
const hubRepoPath = /^https:\/\/huggingface\.co\/([^/?#]+\/[^/?#]+)(?:\/(?:tree|blob)\/([a-f0-9]{40})(?=\/|\?|#|$)|\/|\?|#|$)/i;
const historicalIdPrefix = "historical-hf:";

export function resolveModelLineage(model: LineageIdentity): Lineage | undefined {
  const company = companyPosttrainedLineage(model);
  if (company.length) return { kind: "company", bases: company };
  const historical = model.references?.historical;
  const explicitId = historical?.id ?? model.id;
  const source = hubRepoPath.exec(historical?.details?.sourceUrl ?? model.details?.sourceUrl ?? "");
  const explicitRepo = explicitId?.startsWith(historicalIdPrefix)
    ? explicitId.slice(historicalIdPrefix.length)
    : source?.[1];
  const provider = model.provider.trim();
  const name = model.name.trim();
  const index = explicitRepo
    ? history.get(explicitRepo.toLowerCase())
    : history.get(`${provider}/${name}`.toLowerCase())
      ?? history.get(`${provider}/${splitModelLabel(name).name}`.toLowerCase());
  if (index === undefined) return undefined;
  const entry = lineage.entries[index];
  if (!entry || (source?.[2] && source[2].toLowerCase() !== entry.revision)) return undefined;

  const bases = entry.bases.map(base => {
    const baseRepo = lineage.baseRepos[base];
    const [provider, name] = baseRepo.split("/");
    const brand = historicalPublisherMark({ provider, name });
    const publisher = findCatalogProvider(provider)?.name ?? (brand && !brand.sourceOnly ? brand.mark : provider);
    return { repo: baseRepo, publisher };
  });
  return { kind: "historical", index, revision: entry.revision, bases };
}

export function visibleBasePublishers(model: LineageIdentity): string[] {
  const lineage = resolveModelLineage(model);
  if (!lineage) return [];
  const canonical = (name: string) => catalogPublisherLabel({ provider: name }).trim().toLowerCase();
  const publishers = new Map<string, string>();
  const issuer = canonical(model.provider);
  for (const base of lineage.bases) {
    const key = canonical(base.publisher);
    const baseOwner = base.repo.split("/")[0];
    if (canonical(baseOwner) !== issuer && key !== issuer) publishers.set(key, base.publisher);
  }
  return [...publishers.values()];
}
