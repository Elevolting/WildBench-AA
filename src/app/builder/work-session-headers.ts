import { sampleHeaders } from "../../shared/work-library";

export interface LibraryIdentity { id: string; name: string }
let selected: string | undefined;
export function bindLibrary(id?: string) { selected = id; }
export function joinedHeaders(): Record<string, string> {
  return selected ? { ...sampleHeaders, "X-WildBench-Library": selected } : { ...sampleHeaders };
}
