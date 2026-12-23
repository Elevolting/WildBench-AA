import { benchmarkParticipantKey, readBenchmarkParticipant, type BenchmarkParticipant } from "./benchmark-participant";

/** Facts printed by an individual submission. A split's nominal size is not a run's
 * measured sample count. An index match on a project/model is not this submission. */
export interface SubmissionReference {
  id: string; split: string; splitLabel: string; splitSize: number; title: string; date: string; resolved: number;
  agent: string; agentOrg: string | null; model: string; modelOrg: string | null; effort: string | null;
  configuration: string; checked: boolean; sourceUrl: string;
}
export interface SubmissionAssay {
  dataset: "SWE-bench"; datasetVersion: string; split: string; task: string; sampleCount: number; sampleRef: string;
  metric: "resolved"; unit: "%"; better: "higher"; aggregation: string; runConfiguration: string;
}
/** Reserved for a separately sourced, explicit declaration. The current bundled list
 * has NO such complete record. Never populate it from the user's form, a display card,
 * a folder/date in a URL, or a best match. It is not stored or accepted from an import. */
export interface SubmissionDeclaration {
  runId: string; sourceUrl: string; date: string; resolved: number; entrant: BenchmarkParticipant; assay: SubmissionAssay;
}
export interface SubmissionIntent { runId: string; entrant: BenchmarkParticipant; assay: SubmissionAssay }
export type SubmissionMatch = "reference-only" | "incomplete" | "different-submission" | "different-recipe" | "different-assay" | "matches-declaration";

const known = (v: unknown): v is string => typeof v === "string" && v.trim() === v && !!v && !/^(unknown|undisclosed|multiple|not reported|not applicable|n\/a|未披露|未知|未登记|未提供|不适用)$/i.test(v.trim());
const assayKeys = ["dataset","datasetVersion","split","task","sampleCount","sampleRef","metric","unit","better","aggregation","runConfiguration"] as const;
function validReference(r: SubmissionReference) {
  if (!known(r.id) || !known(r.split) || !Number.isSafeInteger(r.splitSize) || r.splitSize < 1 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return false;
  const day = new Date(r.date + "T00:00:00Z");
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10) !== r.date) return false;
  try { const url = new URL(r.sourceUrl); return url.protocol === "https:" && !url.username && !url.password; }
  catch { return false; }
}
function completeAssay(a: SubmissionAssay) {
  return a.dataset === "SWE-bench" && a.metric === "resolved" && a.unit === "%" && a.better === "higher" &&
    Number.isSafeInteger(a.sampleCount) && a.sampleCount > 0 &&
    [a.datasetVersion,a.split,a.task,a.sampleRef,a.aggregation,a.runConfiguration].every(known);
}
function completeEntrant(p: BenchmarkParticipant) {
  // Two null/undisclosed settings do not prove that two executions used the same setting.
  // This first check deliberately does not interpret "not applicable" or assign defaults.
  return p.members.length === 2 && p.members.filter(m => m.kind === "harness").length === 1 &&
    p.members.every(m => [m.catalogId,m.role,m.version,m.endpoint,m.effort,m.serviceTier,m.configuration].every(known));
}
/** Pure check of declarations, not an attestation, score write or gain calculation.
 * No display-name fallback: matching the object-free frozen recipe preserves member order,
 * catalog identity, version, endpoint, role, effort, service tier and explicit settings. */
export function compareSubmissionScope(run: SubmissionReference, intent: SubmissionIntent, facts?: SubmissionDeclaration): SubmissionMatch {
  if (intent.runId !== run.id) return "different-submission";
  if (!facts) return "reference-only";
  if (!validReference(run)) return "incomplete";
  if (facts.runId !== run.id || facts.date !== run.date || facts.sourceUrl !== run.sourceUrl || facts.resolved !== run.resolved ||
      !Number.isFinite(run.resolved) || run.resolved < 0 || run.resolved > 100) return "different-submission";
  if (![run.agent,run.agentOrg,run.model,run.modelOrg,run.effort,run.configuration].every(known) ||
      /\b(?:multiple|undisclosed)\b|\s[+&]\s/i.test(run.model)) return "incomplete";
  let target: BenchmarkParticipant, declared: BenchmarkParticipant;
  try { target = readBenchmarkParticipant(intent.entrant); declared = readBenchmarkParticipant(facts.entrant); }
  catch { return "incomplete"; }
  if (!completeEntrant(target) || !completeEntrant(declared) || !completeAssay(facts.assay) || !completeAssay(intent.assay)) return "incomplete";
  const tool = declared.members.find(m => m.kind === "harness")!, model = declared.members.find(m => m.kind === "model")!;
  if (tool.name !== run.agent || tool.provider !== run.agentOrg || model.name !== run.model || model.provider !== run.modelOrg ||
      model.effort !== run.effort || benchmarkParticipantKey(target) !== benchmarkParticipantKey(declared)) return "different-recipe";
  if (facts.assay.split !== run.split || facts.assay.runConfiguration !== run.configuration ||
      !assayKeys.every(key => facts.assay[key] === intent.assay[key])) return "different-assay";
  return "matches-declaration";
}
