import { sampleHeaders } from "../../shared/work-library";

export interface LibraryIdentity { id: string; name: string }
export function matrixSelectionKey(library: string) { return "wildbench.matrix-selection.v1." + library; }
export const matrixHandoffKey = "wildbench.matrix-handoff.v1";
let selected: string | undefined;
export function bindLibrary(id?: string) { selected = id; }
export function joinedHeaders(): Record<string, string> {
  return selected ? { ...sampleHeaders, "X-WildBench-Library": selected } : { ...sampleHeaders };
}
