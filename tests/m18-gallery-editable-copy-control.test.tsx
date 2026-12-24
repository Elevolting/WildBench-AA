import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "../src/shared/work-items";
import { GalleryEditableCopyControl } from "../src/app/builder/chart-library/gallery-editable-copy-control";
import { EditableCopyControl } from "../src/app/builder/chart-library/editable-copy-control";
import { LinkedGalleryCopyControl } from "../src/app/builder/chart-library/linked-gallery-copy-control";
import { PairedGalleryCopyControl } from "../src/app/builder/chart-library/paired-gallery-copy-control";
import { RawMetricMatrixCopyControl } from "../src/app/builder/chart-library/raw-metric-matrix-copy-control";
import { PersonalityMatrixCopyControl } from "../src/app/builder/chart-library/personality-matrix-copy-control";
import { BenchmarkEditionGalleryCopyControl } from "../src/app/builder/chart-library/benchmark-edition-gallery-copy-control";
import { CalibrationGalleryCopyControl } from "../src/app/builder/chart-library/calibration-gallery-copy-control";
import { QuarterGalleryCopyControl } from "../src/app/builder/chart-library/quarter-gallery-copy-control";
import { prepareGalleryLinkedCopy } from "../src/app/builder/chart-library/create-linked-editable-copy";
import { prepareGalleryPairedCopy } from "../src/app/builder/chart-library/create-paired-editable-copy";

test("gallery copy routing preserves control identity, joined-source gates and deferred confirmation handlers", () => {
  // Dispatch must only forward the captured item, not inspect its document or call matches.
  const item: Item = { id: "synthetic", version: 4, body: { kind: "chart", id: "synthetic", document: "" } };
  const matches = () => { throw new Error("dispatch must not prepare or read a work"); };
  const props = { library: "synthetic-library", base: item, disabled: true, matches };
  for (const library of [undefined, "", props.library]) for (const base of [undefined, item]) {
    const ctx = { ...props, library, base }, hasSource = Boolean(library && base);
    const linked = GalleryEditableCopyControl({ kind: "linked", ...ctx }), paired = GalleryEditableCopyControl({ kind: "paired", ...ctx });
    assert.equal(linked.type, LinkedGalleryCopyControl);
    assert.deepEqual(linked.props, { ...ctx, prepare: prepareGalleryLinkedCopy });
    assert.equal(paired.type, hasSource ? PairedGalleryCopyControl : EditableCopyControl);
    assert.deepEqual(paired.props, hasSource ? { ...ctx, prepare: prepareGalleryPairedCopy } : ctx);
    for (const kind of ["personality-tree","personality-ranking","fingerprint","trait-elo","rank-correlation","ternary"] as const) {
      const control = GalleryEditableCopyControl({ kind, ...ctx });
      const specialized = kind === "rank-correlation" || kind === "ternary" ? RawMetricMatrixCopyControl : PersonalityMatrixCopyControl;
      assert.equal(control.type, hasSource ? specialized : EditableCopyControl);
      assert.deepEqual(control.props, hasSource ? { library, item: base, disabled: true, matches } : ctx);
      assert.equal(control.key, null);
    }
    assert.equal(GalleryEditableCopyControl({ kind: "benchmark-editions", ...ctx }).type, hasSource ? BenchmarkEditionGalleryCopyControl : EditableCopyControl);
    assert.equal(GalleryEditableCopyControl({ kind: "calibration", ...ctx }).type, CalibrationGalleryCopyControl);
    assert.equal(GalleryEditableCopyControl({ kind: "quarter", ...ctx }).type, QuarterGalleryCopyControl);
    assert.equal(GalleryEditableCopyControl({ kind: "column", ...ctx }).type, EditableCopyControl);
    assert.deepEqual(GalleryEditableCopyControl({ kind: "area-bubble", ...ctx }).props, ctx);
  }
});
