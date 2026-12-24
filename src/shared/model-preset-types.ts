export interface ModelIdentity {
  name: string;
  provider: string;
}

export interface ModelCardDetails {
  facts?: readonly { label: string; value: string }[];
  relatedSources?: readonly { label: string; url: string }[];
  version?: string;
  purpose?: string;
  description?: string;
  sourceUrl?: string;
  sourceKind?: "first-party" | "reference";
}

export interface ModelPreset extends ModelIdentity {
  timelineDate?: { value: string; kind: "release" | "submission" | "registry" | "repository" | "evaluation" };
  family?: { base: ModelPreset | undefined; variants: readonly ModelPreset[] };
  id: string;
  keywords?: string;
  note?: string;
  details?: ModelCardDetails;
  references?: {
    historical?: ModelPreset;
    omniDoc?: ModelPreset;
    releases?: readonly ModelPreset[];
    endpoints?: readonly ModelPreset[];
  };
}
