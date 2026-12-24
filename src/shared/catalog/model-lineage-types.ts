import type { ModelCardDetails, ModelIdentity, ModelPreset } from "./model-preset-entries";

export interface ModelLineageBase {
  repo: string;
  publisher: string;
  sourceUrl: string;
  modelUrl: string;
  intermediates?: readonly { repo: string; sourceUrl: string }[];
}

export interface LineageIdentity extends ModelIdentity {
  id?: string;
  references?: ModelPreset["references"];
  details?: ModelCardDetails;
}
