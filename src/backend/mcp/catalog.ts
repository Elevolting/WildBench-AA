import { z } from "zod";
import type { ModelPreset } from "../../shared/model-preset-types";
import type { RankedModel, RankingDataset } from "../../shared/ranking";
import { libraryId } from "./access";
import { fail } from "./diagnostics";
import { page, searchTerm, slice } from "./protocol";

interface Category { id: string; models: readonly ModelPreset[] }
interface Observation {
  id: string; name: string; provider: string; sourceUrl: string; checked: string; index: string; cost: string;
  duration: string; componentLabels: readonly string[]; componentIds: readonly string[]; caveat: string;
}
export interface References {
  sections: readonly Category[];
  search: (terms: string[]) => readonly Category[];
  evaluationSections: ReadonlySet<string>;
  observation: (id: string) => Observation | undefined;
  combinations: (card: ModelPreset) => readonly Observation[];
  records: (card: ModelPreset) => readonly { title: string; metrics: string; source: string; sourceUrl: string }[];
  ranking: (dataset: RankingDataset, query: URLSearchParams) => {
    match: (row: RankedModel) => boolean;
    measure: (row: RankedModel) => { cost: number | null; costSource: "row" | "snapshot" | null; minutes: number | null };
  };
}
const catalogId = z.string().min(1).max(320).regex(/^[^\p{Cc}]+$/u);
export const catalogQuery = z.strictObject({
  library: libraryId, ...page, q: searchTerm.optional(),
  section: z.enum(["models", "evaluations", "combinations"]).optional(), cardId: catalogId.optional(),
});
export const sourceQuery = z.strictObject({ library: libraryId, ...page, cardId: catalogId, category: searchTerm.optional() });

export function catalog(refs: References, args: z.infer<typeof catalogQuery>) {
  const terms = args.q?.toLowerCase().split(/\s+/) ?? [];
  const matches = refs.search(terms).filter(c => !args.section || (args.section === "combinations"
    ? c.id === "public-combination" : refs.evaluationSections.has(c.id) === (args.section === "evaluations")));
  const cards = matches.flatMap(section => section.models.flatMap(m => args.cardId ? [m, ...m.family?.variants ?? []] : [m])
    .filter(model => !args.cardId || model.id === args.cardId)
    .map(model => ({ category: section.id, cardId: model.id, name: model.name, provider: model.provider,
      version: model.details?.version, date: model.timelineDate, sourceUrl: model.details?.sourceUrl,
      variants: model.family?.variants.map(v => ({ cardId: v.id, name: v.name })), observation: refs.observation(model.id) })));
  return { scope: "builtin", ...slice(cards, args) };
}

export function sources(refs: References, args: z.infer<typeof sourceQuery>) {
  const matches = refs.sections.filter(s => !args.category || s.id === args.category)
    .flatMap(section => section.models.flatMap(m => [m, ...m.family?.variants ?? []])).filter(m => m.id === args.cardId);
  if (matches.length > 1) fail("AMBIGUOUS_CARD", "多个分类使用这个 ID，请同时指定 category。");
  const [model] = matches;
  if (!model) fail("NO_CARD", "请先搜索内置目录，选择准确的卡片 ID。");
  const details = model.details;
  return { scope: "builtin", cardId: model.id, name: model.name, provider: model.provider, source: details?.sourceUrl,
    facts: details?.facts, references: details?.relatedSources,
    combinations: refs.combinations(model).map(c => ({ cardId: c.id, name: c.name, checked: c.checked })),
    ...slice(refs.records(model), args) };
}
