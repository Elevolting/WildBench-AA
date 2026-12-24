import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { applyQuarterPanelEdits, quarterCoordinate, quarterFigurePage, quarterPanelPage, QuarterPanelInputError }
  from "../src/app/builder/studio/_matrix/studio-quarter-panel-model";
import { readStudioQuarterItem, saveStudioQuarterItem } from "../src/app/builder/studio/_matrix/studio-quarter-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { createQuarterSnapshot, projectQuarterSnapshot, serializeQuarterProjection, serializeQuarterSnapshot }
  from "../src/shared/charts/quarter-snapshot";
import { quarterSourceUtf8 } from "../src/shared/charts/quarter-snapshot-source";
import { quarterGalleryTargetInput, quarterGalleryTokens, quarterMatrixWorkMode, readQuarterMatrixWorkDocument }
  from "../src/shared/matrix-quarter-work";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";

const id = "private-source-quarter-panel";
const q2 = Date.UTC(2026, 3), q4 = Date.UTC(2026, 9);
const row = { name: "同名", provider: "同厂", series: "甲" };
const chart = {
  kind: "quarter", title: "季度合成图", description: "作者原话，UTC 与字样均不混写。", source: "合成记录", referenceUrl: "#",
  x: { label: "原日期", format: "date", scale: "linear", better: "higher", reversed: false },
  y: { label: "原延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
  quarterAggregation: "sum",
};
const points = Array.from({ length: 42 }, (_, i) => ({ ...row,
  x: i === 0 ? q2 - .25 : i === 41 ? q4 : q2 + i, y: i === 21 ? 0 : 1,
  ...(i === 21 && { samples: 0, order: 0 }),
}));
const sourceText = "\uFEFF" + JSON.stringify({ ...chart, points });
const sha = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");
function fixture(library = "private-quarter-panel-library") {
  return createQuarterSnapshot(sourceText, { id, version: 1, library, rawSha256: sha(quarterSourceUtf8(sourceText)) },
    { mode: "series", firstObservations: [1] });
}

test("page navigation stages exact quarter edits by source ID with zero distinct from unregistered values", () => {
  const base = fixture();
  const page = quarterPanelPage(base.observations, 1), last = quarterPanelPage(base.observations, 99);
  assert.deepEqual([page.total, page.start, page.end, last.page, last.start, last.end], [42, 20, 40, 2, 40, 42]);
  const row22 = page.rows[1], row41 = last.rows[0];
  const next = applyQuarterPanelEdits(base, new Map([
    [row22.rowId, { value: "6", samples: "", order: "-2" }],
    [row41.rowId, { value: "1.0", samples: "0", order: "0" }],
  ]));
  const reopened = readQuarterMatrixWorkDocument(serializeQuarterSnapshot(next));
  assert.equal(reopened.observations.length, 42);
  assert.equal(reopened.observations[0].utcEpochMs, q2 - .25);
  assert.equal(quarterCoordinate(q2 - .25), (q2 - .25) + " ms UTC");
  assert.equal(quarterCoordinate(q2), "2026-04-01T00:00:00.000Z");
  assert.deepEqual(reopened.observations[21].captured, { value: 0, samples: 0, order: 0 });
  assert.deepEqual(reopened.observations[21].current, { value: 6, samples: null, order: -2 });
  assert.deepEqual(reopened.observations[40].captured, { value: 1, samples: null, order: null });
  assert.deepEqual(reopened.observations[40].current, { value: 1, samples: 0, order: 0 });
  assert.deepEqual(reopened.origin, base.origin);
  const bad = [{ value: "" }, { value: "-0" }, { value: "1e-400" }, { value: "1,000" },
    { samples: "-1" }, { samples: "0.25" }, { samples: "-0" }, { order: "1.4" }] as const;
  for (const edit of bad) assert.throws(() => applyQuarterPanelEdits(base, new Map([[row22.rowId, edit]])),
    (error: unknown) => error instanceof QuarterPanelInputError && error.rowId === row22.rowId);
  assert.equal(serializeQuarterSnapshot(applyQuarterPanelEdits(base, new Map([[row22.rowId, { value: ".0" }]]))),
    serializeQuarterSnapshot(base));
  const derived = projectQuarterSnapshot(reopened);
  assert.deepEqual(derived.quarters.map(q => [q.label, q.values[0], q.observationCounts[0]]),
    [["2026 Q1", 1, 1], ["2026 Q2", 45, 40], ["2026 Q3", null, 0], ["2026 Q4", 1, 1]]);
  const publicText = serializeQuarterProjection(reopened);
  for (const field of [id, base.origin.source.library, "rawSha256", "quarter-observation", "captured"]) {
    assert.equal(publicText.includes(field), false, field);
  }
  assert.throws(() => readChartDocument(publicText));
});

test("large visual pages are only views: empty quarters stay null and the exported aggregate contains all series and dates", () => {
  const points = Array.from({ length: 10 }, (_, i) => ({
    ...row, series: "系列 " + i, x: Date.UTC(i === 9 ? 2030 : 2025, 0), y: i,
  }));
  const raw = JSON.stringify({ ...chart, points });
  const original = createQuarterSnapshot(raw, { id, library: "quarter-plot-lib", version: 1 }, {
    mode: "series", firstObservations: points.map((_, i) => i + 1),
  });
  const derived = projectQuarterSnapshot(original);
  const page = quarterFigurePage(derived, 1, 1);
  assert.deepEqual([page.key, page.quarters.total, page.series.total, page.series.rows.length], ["1:1", 21, 10, 2]);
  assert.deepEqual(page.rows[0].values, [null, null]);
  assert.deepEqual(page.rows[0].observationCounts, [0, 0]);
  assert.deepEqual(page.rows.at(-1)?.values, [null, 9]);
  assert.deepEqual(JSON.parse(serializeQuarterProjection(original)).quarters, derived.quarters);
  assert.equal(JSON.parse(serializeQuarterSnapshot(original)).observations.length, 10);
});

test("page-two save and undo use actual protected Hono transactions; unchanged and malformed edits cause zero writes", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-quarter-panel-"));
  const store = new WorkStore(dir);
  const app = createApi({ version: "test", buildId: "quarter-studio-panel" }, store);
  const library = libraryIdentity(store).id;
  store.save({ id, body: { id, kind: "chart", document: sourceText }, baseVersion: 0, operationId: "seed-native" });
  const original = fixture(library), raw = serializeQuarterSnapshot(original);
  const { id: target, operationId } = quarterGalleryTokens(sha(quarterGalleryTargetInput(raw)));
  store.save({ id: target, body: { id: target, kind: "matrix", document: raw }, baseVersion: 0, operationId },
    undefined, undefined, library);
  bindLibrary(library);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const writes: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    url.pathname = url.pathname.slice(apiPrefix.length);
    if (init?.method === "PUT") {
      assert.equal(new Headers(init.headers).get(intervalMatrixWorkHeader), quarterMatrixWorkMode);
      writes.push(JSON.parse(String(init.body)).operationId);
    }
    return app.request(url, init);
  };
  const accepted = await readStudioQuarterItem(library, target);
  const row22 = quarterPanelPage(original.observations, 1).rows[1];
  assert.throws(() => applyQuarterPanelEdits(original, new Map([[row22.rowId, { value: "" }]])), QuarterPanelInputError);
  const noChange = await saveStudioQuarterItem(library, accepted,
    applyQuarterPanelEdits(original, new Map([[row22.rowId, { value: "0.0" }]])), "quarter-numeric-no-change");
  assert.deepEqual(noChange, accepted);
  assert.deepEqual(writes, []);
  // Leave and rejoin the same library while the real pre-write GET is in flight.
  const stale = saveStudioQuarterItem(library, accepted,
    applyQuarterPanelEdits(original, new Map([[row22.rowId, { value: ".65" }]])), "quarter-previous-visit");
  bindLibrary("other-library");
  bindLibrary(library);
  await assert.rejects(stale, /已变化/);
  assert.deepEqual(writes, []);
  assert.equal(store.get(target)?.version, 1);
  const changed = await saveStudioQuarterItem(library, accepted,
    applyQuarterPanelEdits(original, new Map([[row22.rowId, { value: ".55", order: "-2", samples: "" }]])), "quarter-page-two-edit");
  assert.equal(changed.version, 2);
  assert.deepEqual(readQuarterMatrixWorkDocument(changed.body.document).observations[21].current, { value: .55, samples: null, order: -2 });
  const undone = await saveStudioQuarterItem(library, changed, original, "quarter-undo-page-two");
  assert.equal(undone.version, 3);
  assert.equal(undone.body.document, raw);
  assert.equal((await readStudioQuarterItem(library, target)).body.document, raw);
  assert.equal(store.get(id)?.body.document, sourceText);
  assert.deepEqual(writes, ["quarter-page-two-edit", "quarter-undo-page-two"]);
});
