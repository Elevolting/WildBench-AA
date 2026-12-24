import { quarterSourceUtf8, readQuarterChoice, type QuarterChoice } from "../../../shared/charts/quarter-snapshot-source";
import { createQuarterSnapshot, type QuarterSnapshot } from "../../../shared/charts/quarter-snapshot";
import { quarterGalleryTargetInput, quarterGalleryTokens } from "../../../shared/matrix-quarter-work";
import { quarterWork } from "../studio/_matrix/studio-quarter-work";
import { WorkConflict } from "../studio/work-conflict";
import { observationCopy, type GallerySelection } from "./observation-copy";

export type GalleryQuarterSelection = GallerySelection<QuarterChoice>;
export class GalleryQuarterUnconfirmed extends WorkConflict {}

export const { create: createGalleryQuarterCopy, verify: verifyGalleryQuarterCopy } =
  observationCopy<QuarterSnapshot, QuarterChoice>({
    work: quarterWork,
    readChoice: readQuarterChoice,
    sourceBytes: quarterSourceUtf8,
    snapshot: createQuarterSnapshot,
    targetInput: quarterGalleryTargetInput,
    tokens: quarterGalleryTokens,
    Unconfirmed: GalleryQuarterUnconfirmed,
  });
