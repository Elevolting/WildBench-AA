import { sampleHeaders } from "../../shared/work-library";

export interface LibraryIdentity { id: string; name: string }
export function matrixSelectionKey(library: string) { return "wildbench.matrix-selection.v1." + library; }
let selected: string | undefined;
export function bindLibrary(id?: string) { selected = id; }
export function joinedHeaders(): Record<string, string> {
  return selected ? { ...sampleHeaders, "X-WildBench-Library": selected } : { ...sampleHeaders };
}
