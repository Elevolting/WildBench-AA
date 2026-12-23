import { isDeepStrictEqual } from "node:util";
import type { JsonObject } from "../../shared/document-json";
import type { EvaluationBatch, EvaluationCell, EvaluationField, EvaluationTarget, EvaluationTargetReceipt } from "../../shared/evaluation-batch";
import { previewEvaluationDiff } from "../../shared/evaluation-diff";
import type { EvaluationTable } from "../../shared/evaluation-import";
import { reviewEvaluationQuantities, type Quantity } from "../../shared/evaluation-quantities";
import type { RankedModel } from "../../shared/ranking";
import { benchmarkParticipantKey } from "../../shared/benchmark-participant";
import { preserveMeasurement } from "../../shared/score-measurement";
import { validateBoard, validId, type WorkSnapshot } from "../../shared/work-library";

export function fail(code: "VERSION_CONFLICT" | "OPERATION_CONFLICT" | "NO_CHANGE" | "INVALID" = "INVALID"): never {
  throw Object.assign(new Error(code), { code });
}

export function keys(value: unknown, allowed: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(k => !allowed.includes(k))) fail();
}

export function checkBatch(input: EvaluationBatch, library: string) {
  keys(input, ["library", "batchId", "targets"]);
  if (!validId(library) || input.library !== library || !validId(input.batchId) ||
      !Array.isArray(input.targets) || !input.targets.length || input.targets.length > 20) fail();
  const works = new Set<string>();
  for (const target of input.targets) {
    keys(target, ["review", "settings", "mapping", "format", "fileDigest", "conversionConfirmed", "accept"]);
    const { review, accept, fileDigest, format, conversionConfirmed } = target;
    if (!validId(review?.id) || works.has(review.id) || review.library !== library ||
        !Number.isSafeInteger(review.version) || review.version < 1 || !Array.isArray(review.rows) ||
        !review.rows.length || review.rows.length > 2000 || !Array.isArray(accept) || accept.length > review.rows.length * 3 ||
        typeof fileDigest !== "string" || !/^[a-f0-9]{64}$/.test(fileDigest) ||
        (format !== "csv" && format !== "json") || typeof conversionConfirmed !== "boolean") fail();
    works.add(review.id);
  }
}

function measured(value: number | null): Quantity {
  return value === null ? { state: "missing" } : { state: "measured", value };
}

function amount(quantity: Quantity) {
  if (quantity.state === "measured" && typeof quantity.value === "number") return quantity.value;
  if (quantity.state === "missing" || quantity.state === "not-evaluated") return null;
  return fail();
}

// Reconstitute only mapped columns. No private file blob or unrelated column
// crosses this boundary. Run the original parser, units, identity and diff
// rules again on the immutable revision; never trust a browser-computed total.
function recheck(target: EvaluationTarget, work: WorkSnapshot) {
  const { review, mapping, settings, conversionConfirmed, format } = target;
  const { library, id, version } = review;
  const primary = ["modelId", "endpoint", "effort", "score", "latencyMs", "source"];
  const extra = ["scoreState", "latencyState", "cost", "costState"];
  keys(mapping, primary);
  keys(settings, [...extra, "scoreDirection", "latencyDirection", "latencyUnit", "costDirection", "costUnit"]);
  if ([...Object.values(mapping), ...Object.values(settings)].some(v => typeof v !== "string" || v.length > 128)) fail();
  const { modelId, endpoint, effort, score, latencyMs, source } = mapping;
  const { scoreState, latencyState, cost, costState } = settings;
  const columns = [modelId, endpoint, effort, score, latencyMs, source, scoreState, latencyState, cost, costState];
  const headings = columns.filter((v): v is string => !!v);
  if (columns.slice(0, 6).some(v => !v?.trim()) ||
      new Set(headings.map(name => name.trim())).size !== headings.length) fail();
  const additions: { rowId: string; endpoint: string; effort: string }[] = [];
  let preceding = 0;
  const table: EvaluationTable = {
    format, header: 1, headings,
    rows: review.rows.map(r => {
      if (!Number.isSafeInteger(r.line) || r.line <= preceding || r.line > 1048576 ||
          !r.endpoint || !r.effort || typeof r.source !== "string" ||
          /[\x00-\x1f\x7f]|(?:^|\s)(?:[a-z]:[\\/]|\.{0,2}\/)|file:|data:|\\|Bearer\s|[?&](?:key|token|signature)=/i.test(r.source)) fail();
      preceding = r.line;
      if (r.addition) additions.push({ rowId: r.rowId, endpoint: r.endpoint, effort: r.effort });
      const cells = [r.rowId, r.endpoint, r.effort, amount(r.score), amount(r.latency), r.source,
        r.score.state, r.latency.state, r.cost && amount(r.cost), r.cost?.state];
      return { line: r.line, cells: cells.filter((_, i) => !!columns[i]) };
    }),
  };
  const scope = { library, id, version };
  const regenerated = reviewEvaluationQuantities(table, mapping, settings, { ...scope, dataset: work.body.dataset },
    { ...scope, table, mapping, rows: additions });
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(regenerated)), review)) fail();
  return previewEvaluationDiff(library, work, regenerated, conversionConfirmed ? regenerated : undefined);
}

export function fieldKey(rowId: string, field: EvaluationField) { return JSON.stringify([rowId, field]); }
export interface ChangePlan {
  target: EvaluationTargetReceipt;
  body: JsonObject;
}

export function planImport(input: EvaluationTarget, work: WorkSnapshot, previous: Map<string, EvaluationCell>,
  timestamp: string): ChangePlan {
  const { review, mapping, settings, format, fileDigest, accept } = input;
  const diff = recheck(input, work);
  const choices = new Map<string, boolean>();
  for (const action of accept) {
    keys(action, ["rowId", "field", "override"]);
    const key = fieldKey(action.rowId, action.field);
    if (choices.has(key) || typeof action.rowId !== "string" ||
        !["score", "cost", "latencyMs"].includes(action.field) ||
        (action.override !== undefined && typeof action.override !== "boolean")) fail();
    choices.set(key, !!action.override);
  }
  const body = structuredClone(work.body) as unknown as JsonObject;
  validateBoard(body, work.id);
  const models = new Map(body.dataset.models.map(row => [row.rowId, row]));
  const cells: EvaluationCell[] = [];
  for (const [index, row] of diff.rows.entries()) {
    const { rowId, line, endpoint, effort, incomingSource: source } = row;
    if (!endpoint || !effort) fail();
    const model = models.get(rowId);
    const original = model && { ...model };
    const proposal = review.rows[index];
    for (const field of ["score", "cost", "latencyMs"] as const) {
      const incoming = proposal[field];
      if (!incoming) continue;
      const change = field === "latencyMs" ? undefined : row[field];
      const key = fieldKey(rowId, field);
      const override = choices.get(key);
      const selected = choices.delete(key);
      const prior = previous.get(key);
      const comparable = prior?.endpoint === endpoint && prior?.effort === effort;
      const projected = field !== "latencyMs" && incoming.state === "measured";
      const before = model && field !== "latencyMs" && projected ? measured(model[field]) :
        comparable ? prior.incoming : null;
      if (selected && (!model || (change?.status === "conflict" && !override))) fail();
      const unchanged = projected ? change?.status === "unchanged" && (!comparable || prior.incoming?.state === "measured") :
        isDeepStrictEqual(before, incoming) && prior?.source === source;
      const accepted = selected && !unchanged;
      if (accepted && model && field !== "latencyMs" && incoming.state === "measured") model[field] = incoming.value;
      cells.push({
        rowId, line, endpoint, effort, source, field, before, incoming, accepted, projected: accepted && projected,
        ...(field === "latencyMs" ? { original: proposal.latency } : {}),
        reason: !model ? "addition" : unchanged ? "unchanged" : !selected ?
          change?.status === "conflict" ? "conflict" : "keep" : projected ? "applied" : "recorded",
      });
    }
    if (model && original && model.score !== original.score) {
      // Preserve the immutable original measurement. Do not attribute an
      // imported score to an old confidence interval or rewrite its source.
      const updated = preserveMeasurement(original, model, body.dataset);
      delete model.ci;
      delete model.votes;
      Object.assign(model, updated);
    }
  }
  if (choices.size) fail();
  const acceptedVersion = cells.some(c => c.accepted) ? work.version + 1 : null;
  if (acceptedVersion !== null) body.updatedAt = timestamp;
  validateBoard(body, work.id);
  return { body, target: { id: work.id, baseVersion: work.version, acceptedVersion, mapping, settings, format, fileDigest, cells } };
}

// A later edit to the same score (including its measurement binding) is not
// reversible by this batch. Unrelated cost, presentation and name-independent
// row reorders are preserved. Compare every intermediate revision, not only
// the head: 85 -> 83 -> 85 is still a user edit.
export function binding(work: WorkSnapshot, model: RankedModel | undefined, field: EvaluationField, participantScoped = true) {
  if (!model) return null;
  const { dataset } = work.body;
  return [dataset.metric, dataset.sortDirection, field === "cost" && dataset.costLabel,
    model.name, model.provider, model.endpoint, model.serviceTier, model.originalIdentity, model.originalMeasurement,
    // Current entrant is distinct from its original source. A later author may
    // assign a new entrant to the same row ID, with the same displayed value.
    // Legacy sealed receipts alone are verified under the earlier binding.
    ...(participantScoped ? [model.participant ? [model.participant.id, benchmarkParticipantKey(model.participant)] : null] : []),
    ...(field === "score" ? [model.score, model.ci, model.votes] : field === "cost" ? [model.cost] : [])];
}
