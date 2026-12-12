import type { ModelPreset } from "./model-preset-entries";
import type { BuiltinProviderEntry } from "./provider-catalog";
import { UNIVERSITY_DATA } from "./university-data";

export const UNIVERSITY_CATEGORY = "universities";
export const UNIVERSITY_LABEL = "中国高校";
export const UNIVERSITY_SEARCH_HINT = "搜索校名、简称、英文标识或曾用名";
export const UNIVERSITY_MEMBERSHIPS = [
  { id: "985", label: "985" },
  { id: "211", label: "211" },
  { id: "double-first-class", label: "双一流" },
] as const;

type UniversityMembership = typeof UNIVERSITY_MEMBERSHIPS[number]["id"];

export interface UniversityEntry {
  id: string;
  name: string;
  shortName: string;
  abbreviation: string;
  aliases: readonly string[];
  formerNames: readonly string[];
  memberships: readonly UniversityMembership[];
  website?: string;
  logoFile: string;
  logoSource?: string;
  color: string;
}

export type UniversityFilter = "all" | UniversityMembership;

export function universityFilter(value: string): UniversityFilter {
  return UNIVERSITY_MEMBERSHIPS.find(membership => membership.id === value)?.id ?? "all";
}

const universities: readonly UniversityEntry[] = UNIVERSITY_DATA;
const universitiesByName = new Map(universities.map(university => [university.name, university]));

export function universityByName(name: string): UniversityEntry | undefined {
  return universitiesByName.get(name);
}

export function universityMembershipLabel(university: UniversityEntry): string {
  return UNIVERSITY_MEMBERSHIPS.filter(({ id }) => university.memberships.includes(id)).map(({ label }) => label).join(" · ");
}

export function universityMatchesMembership(name: string, filter: UniversityFilter): boolean {
  return filter === "all" || universityByName(name)?.memberships.includes(filter) === true;
}

export function universityCount(count: number): string {
  return `共 ${count} 所高校`;
}

export function universitySearchTerms(university: UniversityEntry): readonly string[] {
  return [UNIVERSITY_LABEL, university.name, university.shortName, university.abbreviation,
    universityMembershipLabel(university), ...university.aliases, ...university.formerNames];
}

export const UNIVERSITY_PROVIDERS: readonly BuiltinProviderEntry[] = universities.map(university => ({
  name: university.name,
  alias: university.aliases.join(" · "),
  category: UNIVERSITY_CATEGORY,
  color: university.color,
  logoFile: university.logoFile,
}));

export function otherUniversityNames(university: UniversityEntry): readonly { label: string; value: string }[] {
  const primary = [university.name, university.shortName, university.abbreviation].map(name => name.toLowerCase());
  const aliases = university.aliases.filter(name => !primary.includes(name.toLowerCase()));
  return [
    ...(aliases.length ? [{ label: "其他名称", value: aliases.join("、") }] : []),
    ...(university.formerNames.length ? [{ label: "曾用名", value: university.formerNames.join("、") }] : []),
  ];
}

export const UNIVERSITY_CARDS: readonly ModelPreset[] = universities.map(university => ({
  id: `university-${university.id}`,
  name: university.name,
  provider: university.name,
  keywords: universitySearchTerms(university).join(" "),
  details: {
    facts: [
      { label: "建设类别", value: universityMembershipLabel(university) },
      { label: "中文简称", value: university.shortName },
      { label: "英文标识", value: university.abbreviation },
      ...otherUniversityNames(university),
    ],
    ...(university.website ? { sourceUrl: university.website, sourceKind: "first-party" as const } : {}),
    ...(university.logoSource ? { relatedSources: [{ label: "校徽来源", url: university.logoSource }] } : {}),
  },
}));
