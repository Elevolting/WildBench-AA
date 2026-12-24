import { z } from "zod";
import { parseSnapshot } from "../../shared/work-library";
import type { JsonObject } from "../../shared/document-json";
import { publicUrl } from "../../shared/matrix-public-sources";
import { unsafePublicationText } from "../../shared/publication-scope";
import { matrixTableColumns } from "../../shared/matrix-paper-columns";
import { defaultTaskCostLabel, taskUnit } from "../../shared/ranking-measures";
import { competitionRanks, type RankedModel } from "../../shared/ranking";
import { rankingQuery, serviceLabel } from "../../shared/ranking-query";
import { selectRankingPublication } from "../../shared/ranking-roster";
import { rankingPublicText } from "../../shared/ranking-publication-snapshot";
import { hasIdentityChange, hasMeasurementEdit, manualSource } from "../../shared/score-measurement";
import { revisionComposition } from "../../shared/participant-history";
import { publicCompositionCaption, type PublicComposition } from "../../shared/public-participant";
import { participantLabelScope, participantSearch, publicParticipantVariant } from "../../shared/participant-display";
import { defaultMatrixPresentation } from "../../shared/matrix-presentation";
import { matrixPublication } from "../../shared/matrix-scoring";
import { readMatrixFile } from "../../shared/matrix-document";
import type { Snapshot } from "../work-library/store";
import { pin, workId, type Session } from "./access";
import { fail } from "./diagnostics";
import { page, searchTerm, slice } from "./protocol";

export const rowId = z.string().min(1).max(128).regex(/^[\p{L}\p{N}_.:-]+$/u);
const filter = { ...pin, ...page, q: searchTerm.optional(), combinationsOnly: z.boolean().optional() };
export const rankQuery = z.strictObject({ ...filter, vendor: searchTerm.optional(), tier: searchTerm.optional(),
  api: z.enum(["public", "private", "unknown"]).optional(), budgetUsdPerTask: z.number().nonnegative().optional(),
  minutesPerTask: z.number().nonnegative().optional(), top: z.int().min(1).max(500).optional() });
export const matrixQuery = z.strictObject({ ...filter, columnId: workId.optional() });

export function safeLabel(text: string) {
  if (unsafePublicationText(text)) return "〔已隐去私有文字〕";
  try { return rankingPublicText(text, 512); }
  catch (error) {
    if (error instanceof TypeError) return "〔已隐去私有文字〕";
    throw error;
  }
}

export function safeComposition(composition: PublicComposition) {
  return ![composition.displayName, ...composition.members.flatMap(member =>
    [member.name, member.role, member.version, member.effort, member.serviceTier])].some(v => v && unsafePublicationText(v));
}

export function rankingBody(saved: Snapshot) {
  if (saved.body.kind !== undefined || "document" in saved.body) fail("NOT_RANKING", "请选择单榜作品。");
  return parseSnapshot({ id: saved.id, version: saved.version, body: saved.body as JsonObject }).body;
}

export function matrixBody(saved: Snapshot, library: string) {
  if (saved.body.kind !== "matrix" || typeof saved.body.document !== "string") fail("NOT_MATRIX", "请选择矩阵作品。");
  const draft = readMatrixFile(saved.body.document);
  const origin = draft.gainOrigin?.baseline.record.source ?? draft.fixedSideOrigin?.source;
  if (draft.privateHandoff || draft.boxTransfer || draft.intervalTransfer || origin && origin.library !== library) {
    fail("PROTECTED", "这份作品包含受保护的来源，请在原工作台查看。");
  }
  if (!draft.rowIds || !draft.columnIds) fail("NO_ID", "旧稿缺少稳定行列标识，请在工作台另存副本。");
  return { ...draft, rowIds: draft.rowIds, columnIds: draft.columnIds };
}

type Entrant = Pick<RankedModel, "name" | "provider" | "participant">;
function identity(row: Entrant) {
  const projected = row.participant ? revisionComposition(row.participant) : null;
  return { name: safeLabel(row.name), provider: safeLabel(row.provider),
    composition: projected && projected !== "withheld" && !safeComposition(projected) ? "withheld" : projected,
    variant: publicParticipantVariant(row) };
}

export function editSubject(row: Entrant) {
  const { name, provider, composition } = identity(row);
  const configuration = composition && composition !== "withheld" ? publicCompositionCaption(composition, name) : undefined;
  return { name, provider, configuration };
}

function reading(row: RankedModel) {
  if (hasIdentityChange(row)) return { state: "identity-unmatched" };
  const prior = row.originalMeasurement;
  if (!prior) return { state: "author-value" };
  const e = prior.evaluation;
  return { state: hasMeasurementEdit(row) ? "edited" : prior.source === manualSource ? "author-value" : "original",
    scoreEdited: row.score !== prior.score, costEdited: row.cost !== prior.cost, score: prior.score, cost: prior.cost,
    source: safeLabel(prior.source), url: publicUrl(prior.sourceUrl) ? prior.sourceUrl : null,
    evaluation: e && { dataset: e.dataset, version: e.datasetVersion, task: e.task, date: e.date,
      sampleCount: e.sampleCount, modelVersion: e.modelVersion, effort: e.reasoningEffort } };
}

export function ranking(session: Session, args: z.infer<typeof rankQuery>) {
  const { dataset, studioPresentation } = rankingBody(session.revision(args));
  const query = new URLSearchParams();
  const { q, vendor, tier, api, budgetUsdPerTask: budget, minutesPerTask: minutes } = args;
  for (const [key, value] of Object.entries({ q, vendor, tier, api, budget, minutes })) {
    if (value !== undefined) query.set(key, String(value));
  }
  // Private endpoint text must not affect public search results.
  const { match, measure } = rankingQuery(dataset, query, row => serviceLabel({ ...row, endpoint: undefined }));
  const top = args.top ?? studioPresentation?.topN ?? 0;
  const visible = participantLabelScope(dataset.models).filter(row => !row.hidden &&
    (!args.combinationsOnly || row.participant?.members.length === 2));
  const matches = visible.filter(match);
  const { displayModels } = selectRankingPublication(matches, dataset, "visible", String(top));
  const ranks = competitionRanks(displayModels, dataset.sortDirection ?? "desc");
  const secondary = dataset.costLabel ?? defaultTaskCostLabel;
  const selected = slice(displayModels, args);
  return { id: args.id, version: args.version, title: safeLabel(dataset.title), metric: safeLabel(dataset.metric),
    better: dataset.sortDirection === "asc" ? "lower" : "higher", secondary: safeLabel(secondary),
    secondaryTaskUnit: taskUnit(secondary), displayOrder: dataset.displayOrder ?? "score", top,
    source: safeLabel(dataset.source), sourceUrl: publicUrl(dataset.sourceUrl) ? dataset.sourceUrl : null,
    coverage: { visible: visible.length, matched: matches.length,
      comparableCost: visible.filter(row => measure(row).cost !== null).length,
      knownDuration: visible.filter(row => measure(row).minutes !== null).length },
    ...selected, items: selected.items.map(row => {
      const task = measure(row);
      return { rowId: row.rowId, ...identity(row), rank: ranks.get(row.score), score: row.score,
        cost: row.cost, usdPerTask: task.cost, costSource: task.costSource, minutesPerTask: task.minutes,
        publicApi: row.publicApi, tier: row.serviceTier && safeLabel(row.serviceTier), reading: reading(row) };
    }) };
}

export function matrix(session: Session, args: z.infer<typeof matrixQuery>) {
  const draft = matrixBody(session.revision(args), args.library);
  const { rowIds, columnIds, spec, appearance } = draft;
  const publication = matrixPublication(draft, draft.presentation ?? defaultMatrixPresentation("table"));
  const roster = participantLabelScope(spec.rows);
  const terms = args.q?.toLowerCase().split(/\s+/) ?? [];
  const rows = publication.publishedRows.map(item => ({ ...item, index: publication.visibleIndices[item.originalIndex] }))
    .filter(({ index }) => {
      const row = roster[index];
      const label = [row.name, row.provider, participantSearch(row)].join(" ").toLowerCase();
      return (!args.combinationsOnly || row.participant?.members.length === 2) && terms.every(t => label.includes(t));
    });
  const layout = draft.presentation?.viewMode === "table" ?
    matrixTableColumns(spec.measures, columnIds, draft.presentation.figureStyle?.frame) : null;
  const columns = (layout?.visible ?? columnIds.map((_, i) => i)).flatMap(i => {
    const id = columnIds[i];
    if (layout?.options[i]?.hidden) return [];
    if (args.columnId && args.columnId !== id) return [];
    const measure = spec.measures[i];
    const entered = rows.filter(({ index }) => appearance.participation[i]?.includes(index) !== false);
    const alias = layout?.options[i]?.alias;
    return [{ id, index: i, label: safeLabel(measure.label), displayLabel: alias && safeLabel(alias),
      unit: measure.unit ? safeLabel(measure.unit) : null, better: measure.better,
      role: measure.role ?? "score", weight: publication.effectiveWeights[i], entered: entered.length,
      measured: entered.filter(({ row }) => row.values[i] !== null).length }];
  });
  if (!columns.length) fail("NO_COLUMN", "所选版本没有这列，请按稳定列 ID 查询。");
  const selected = slice(rows, args);
  return { id: args.id, version: args.version, title: safeLabel(spec.title), source: safeLabel(spec.source),
    sourceUrl: publicUrl(spec.referenceUrl) ? spec.referenceUrl : null,
    columns, normalized: publication.isNormalizedWeighted, completeOnly: publication.completeOnly,
    rosterControlsScoring: publication.combinationRoster,
    ...selected, items: selected.items.map(({ index, row, weightedScore, measured, possible }) => ({
      rowId: rowIds[index], ...identity(roster[index]), weightedScore, measured, possible,
      cells: columns.map(({ id, index: i }) => {
        const entered = appearance.participation[i]?.includes(index) !== false;
        return { columnId: id, state: !entered ? "not-entered" : row.values[i] === null ? "missing" : "registered",
          value: entered ? row.values[i] : null,
          citation: entered ? draft.publicMeasurements?.find(x => x.rowId === rowIds[index] && x.columnId === id) : undefined };
      }),
    })) };
}
