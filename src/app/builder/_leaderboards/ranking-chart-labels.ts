import { participantCompact, participantCaption, participantLabelScope } from "../../../shared/participant-display";
import type { RankedModel } from "../../../shared/ranking";
import { splitModelLabel } from "../../../shared/catalog/model-label";

export interface ChartLabel {
  name: string;
  effort: string;
  detail: string;
  full: string;
  compact: string;
}

const pointLimit = 31;

function shorten(value: string, limit: number): string {
  const letters = Array.from(value);
  if (letters.length <= limit) return value;
  const head = Math.ceil((limit - 1) * 0.6);
  return letters.slice(0, head).join("") + "…" + letters.slice(letters.length - (limit - head - 1)).join("");
}

function compactName(original: string, detail: string): string {
  const { name, effort } = splitModelLabel(original);
  const detailRoom = Math.max(7, Math.min(12, pointLimit - Array.from(original).length - 3));
  const suffix = detail ? " · " + shorten(detail, detailRoom) : "";
  const room = pointLimit - Array.from(suffix).length;
  if (Array.from(original).length <= room) return original + suffix;
  const level = effort ? " (" + shorten(effort, 8) + ")" : "";
  return shorten(name, room - Array.from(level).length) + level + suffix;
}

function joinDetails(fields: (string | undefined)[]): string {
  return [...new Set(fields.filter(Boolean))].join(" · ");
}

function labelFor(model: RankedModel, peers: readonly RankedModel[]): ChartLabel {
  const caption=participantCaption(model);
  if(caption){
    return {name:model.name,effort:"",detail:caption,full:model.name+" · "+caption,compact:participantCompact(model)};
  }
  const provider = peers.some(peer => peer.provider !== model.provider) ? model.provider : undefined;
  const detail = joinDetails([model.serviceTier, model.endpoint, provider]);
  const compactDetail = (["serviceTier", "endpoint", "provider"] as const)
    .find(field => (field !== "provider" || provider) && model[field] &&
      !peers.some(peer => peer !== model && peer[field] === model[field]));
  return {
    ...splitModelLabel(model.name),
    detail,
    full: joinDetails([model.name, detail]),
    compact: compactName(model.name, compactDetail ? model[compactDetail] ?? detail : detail),
  };
}

export function withProvider(label: ChartLabel, provider: string): string {
  return label.detail.split(" · ").includes(provider) ? label.full : label.full + " · " + provider;
}

function groupBy<T>(items: readonly T[], keyFor: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyFor(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** Keep chart text separate from source names used for icons, grouping and export. */
export function chartLabelsFor(models: readonly RankedModel[]): readonly ChartLabel[] {
  models=participantLabelScope(models);
  const byName = groupBy(models, model => model.name);
  const labels = models.map(model => labelFor(model, byName.get(model.name) ?? []));
  const groups = groupBy([...labels.keys()], index => labels[index].compact);
  for (const indices of groups.values()) {
    if (indices.length < 2) continue;
    const ordered = [...indices].sort((left, right) =>
      (models[left].rowId ?? "").localeCompare(models[right].rowId ?? "") || left - right);
    ordered.forEach((index, position) => {
      const label = labels[index];
      const ordinal = "配置 " + (position + 1);
      labels[index] = {
        ...label,
        detail: joinDetails([label.detail, ordinal]),
        full: joinDetails([label.full, ordinal]),
        compact: models[index].participant
          ? shorten(label.compact,pointLimit-ordinal.length-3)+" · "+ordinal
          : compactName(models[index].name, joinDetails([label.detail, ordinal])),
      };
    });
  }
  return labels;
}


/** Preserve a saved observation token across independent chart sorts. */
export function chartLabelsForObservations<T extends RankedModel & { sourceObservation?: number }>(models: readonly T[]): readonly ChartLabel[] {
  const labels = chartLabelsFor(models);
  if (!models.some(model => model.sourceObservation !== undefined)) return labels;
  const observation = (model: T) => JSON.stringify([model.sourceObservation, model.name, model.provider]);
  const byObservation = groupBy(models, observation);
  return labels.map((original, index) => {
    const model = models[index];
    if (model.sourceObservation === undefined) return original;
    const token = "原点 " + model.sourceObservation;
    if(model.participant) return {...original,detail:joinDetails([original.detail,token]),full:joinDetails([original.full,token]),
      compact:shorten(original.compact,pointLimit-token.length-3)+" · "+token};
    const peers = byObservation.get(observation(model))!;
    const detail = peers.length > 1 ? joinDetails([token, original.detail]) : token;
    return { ...splitModelLabel(model.name), detail, full: joinDetails([model.name, detail]), compact: compactName(model.name, detail) };
  });
}
