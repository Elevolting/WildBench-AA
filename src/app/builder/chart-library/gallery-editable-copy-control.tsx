"use client";

import type { ChartSpec } from "../../../shared/charts/chart-spec";
import type { GroupedGalleryProps } from "./grouped-gallery-copy-control";
import { EditableCopyControl } from "./editable-copy-control";
import { CalibrationGalleryCopyControl } from "./calibration-gallery-copy-control";
import { QuarterGalleryCopyControl } from "./quarter-gallery-copy-control";
import { LinkedGalleryCopyControl } from "./linked-gallery-copy-control";
import { prepareGalleryLinkedCopy } from "./create-linked-editable-copy";
import { BenchmarkEditionGalleryCopyControl } from "./benchmark-edition-gallery-copy-control";
import { PersonalityMatrixCopyControl } from "./personality-matrix-copy-control";
import { RawMetricMatrixCopyControl } from "./raw-metric-matrix-copy-control";
import { PairedGalleryCopyControl } from "./paired-gallery-copy-control";
import { prepareGalleryPairedCopy } from "./create-paired-editable-copy";

/** Route to the existing confirmation control without invoking copy.
 * The gallery owns its live base/dirty/permission checks; each control retains
 * its own confirmation, state, and preparation protocol. */
export function GalleryEditableCopyControl({ kind, ...props }: GroupedGalleryProps & { kind: ChartSpec["kind"] }) {
  switch (kind) {
    case "calibration": return <CalibrationGalleryCopyControl {...props} />;
    case "quarter": return <QuarterGalleryCopyControl {...props} />;
    case "linked": return <LinkedGalleryCopyControl {...props} prepare={prepareGalleryLinkedCopy} />;
  }

  const { library, base, disabled, matches } = props;
  if (library && base) {
    const itemProps = { library, item: base, disabled, matches };
    switch (kind) {
      case "benchmark-editions": return <BenchmarkEditionGalleryCopyControl {...props} />;
      case "personality-tree": case "personality-ranking": case "fingerprint": case "trait-elo":
        return <PersonalityMatrixCopyControl {...itemProps} />;
      case "rank-correlation": case "ternary": return <RawMetricMatrixCopyControl {...itemProps} />;
      case "paired": return <PairedGalleryCopyControl {...props} prepare={prepareGalleryPairedCopy} />;
    }
  }
  return <EditableCopyControl {...props} />;
}
