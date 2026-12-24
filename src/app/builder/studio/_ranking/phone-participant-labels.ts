import type { RankedModel } from "../../../../shared/ranking";
import { MODEL_LABEL_MAX_LENGTH } from "../../../../shared/ranking-limits";
import { participantCaption } from "../../../../shared/participant-display";
import { projectPublicComposition, publicationText } from "../../../../shared/public-participant";

function publicName(row: RankedModel): string {
  const p = row.participant!;
  const name = publicationText(row.visualLabel ?? row.name, MODEL_LABEL_MAX_LENGTH);
  // Check exactly the printable member fields. Never "rescue" an unsafe label
  // by printing a private endpoint, configuration, identity or recipe key.
  projectPublicComposition(p);
  return name + " · " + participantCaption({ name, participant: p });
}

const scopeIssue = () => new TypeError("参评行与当前榜单不一致，请重新打开手机分享预览。");

/** Resolve neutral numbers on the whole author roster, but pass only visible
 * labels to the canvas and its font collector. Repeated measurements of ONE
 * entrant get observation numbers, never distinct configuration numbers. */
export function phoneParticipantLabels(roster: readonly RankedModel[], shown: readonly RankedModel[]): ReadonlyMap<string, string> {
  const labels = new Map<string, string>();
  if (!shown.some(row => row.participant)) return labels;
  const visible = new Set(shown.filter(row => row.participant).map(row => row.rowId));
  const groups = new Map<string, Map<string, Set<string>>>();
  for (const row of roster) {
    if (!row.participant || !row.rowId) continue;
    let name: string;
    try { name = publicName(row); }
    catch (error) {
      if (!(error instanceof TypeError)) throw error;
      if (visible.has(row.rowId)) throw new TypeError("成员公开名称、角色或档位含网址、路径或不适合分享的文字；未生成手机图。可调整公开标签或保留完整本地 JSON。");
      continue;
    }
    let entrants = groups.get(name);
    if (!entrants) groups.set(name, entrants = new Map());
    let records = entrants.get(row.participant.id);
    if (!records) entrants.set(row.participant.id, records = new Set());
    records.add(row.rowId);
  }
  for (const row of shown) {
    if (!row.participant) continue;
    if (!row.rowId) throw scopeIssue();
    const name = publicName(row), entrants = groups.get(name), records = entrants?.get(row.participant.id);
    if (!entrants || !records?.has(row.rowId)) throw scopeIssue();
    const scheme = entrants.size > 1 ? " · 同名方案 " + (Array.from(entrants.keys()).sort().indexOf(row.participant.id) + 1) : "";
    const observation = records.size > 1 ? " · 观测 " + (Array.from(records).sort().indexOf(row.rowId) + 1) : "";
    labels.set(row.rowId, name + scheme + observation);
  }
  return labels;
}
