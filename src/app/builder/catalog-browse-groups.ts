import { catalogPublisherLabel } from "./catalog-display-name";
import type { ModelPreset } from "./model-preset-entries";

export type BrowseMode = "category" | "publisher" | "date";
export type DateKind = NonNullable<ModelPreset["timelineDate"]>["kind"];
export const dateLabels: Record<DateKind, string> = {
  release: "发布事件", submission: "评测提交", registry: "API 目录登记", repository: "权重仓库创建", evaluation: "评测日期",
};
export interface CatalogItem { model: ModelPreset; category: string; date?: ModelPreset["timelineDate"] }
interface CatalogSection { id: string; label: string; models: readonly ModelPreset[] }
interface Subgroup { label: string; items: CatalogItem[] }
interface BrowseGroup { id: string; label: string; groups: Subgroup[] }

export function publisherName(model: Pick<ModelPreset, "provider">): string {
  return catalogPublisherLabel(model);
}

export function browseDate(model: ModelPreset, kind: DateKind | "all"): ModelPreset["timelineDate"] {
  if (kind === "all" && model.timelineDate) return model.timelineDate;
  const refs = model.references;
  const related = [...refs?.releases ?? [], ...refs?.endpoints ?? [], refs?.historical, refs?.omniDoc];
  const dates = [model.timelineDate, ...related.map(record => record?.timelineDate)]
    .filter((date): date is NonNullable<ModelPreset["timelineDate"]> => Boolean(date && (kind === "all" || date.kind === kind)));
  return dates.reduce<ModelPreset["timelineDate"]>((earliest, date) => !earliest || date.value < earliest.value ? date : earliest, undefined);
}

export function browseGroups(sections: readonly CatalogSection[], mode: BrowseMode, dateKind: DateKind | "all"): BrowseGroup[] {
  if (mode === "category") return sections.map(({ id, label, models }) =>
    ({ id, label, groups: [{ label: "", items: models.map(model => ({ model, category: id })) }] }));

  const grouped = new Map<string, Map<string, CatalogItem[]>>();
  for (const { id, models } of sections) for (const model of models) {
    const publisher = publisherName(model);
    const initial = publisher.charAt(0).toUpperCase();
    const chosenDate = mode === "date" ? browseDate(model, dateKind) : undefined;
    const date = chosenDate?.value;
    const main = mode === "date" ? (date?.slice(0, 4) ?? "日期未收录")
      : /^[A-Z]$/.test(initial) ? initial : /^\d$/.test(initial) ? "0–9" : "其他";
    const sub = mode === "publisher" ? publisher : (date?.slice(0, 7) ?? "");
    let grouping = grouped.get(main);
    if (!grouping) { grouping = new Map(); grouped.set(main, grouping); }
    let items = grouping.get(sub);
    if (!items) { items = []; grouping.set(sub, items); }
    items.push({ model, category: id, date: chosenDate });
  }
  const groups = Array.from(grouped, ([label, subdivisions]) => {
    const subgroups = Array.from(subdivisions, ([sub, items]) => ({
      label: sub,
      items: items.sort((a, b) =>
        (mode === "date" ? (b.date?.value ?? "").localeCompare(a.date?.value ?? "") : 0)
        || a.model.name.localeCompare(b.model.name, "zh-Hans")),
    }));
    subgroups.sort((a, b) => mode === "date" ? b.label.localeCompare(a.label) : a.label.localeCompare(b.label, "zh-Hans"));
    return { id: mode + "-" + label, label, groups: subgroups };
  });
  return groups.sort((a, b) => {
    if (mode === "publisher") return a.label.localeCompare(b.label, "en");
    if (a.label === "日期未收录" || b.label === "日期未收录") return Number(a.label === "日期未收录") - Number(b.label === "日期未收录");
    return b.label.localeCompare(a.label);
  });
}
