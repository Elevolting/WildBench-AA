import assert from "node:assert/strict";
import { test } from "node:test";
import { movement, publicationPoster, publicationReport } from "../src/app/builder/studio/publication-poster";
import { compareMatrixPublications } from "../src/shared/matrix-publication-diff";
import type { PublicationRecord } from "../src/shared/matrix-publication-snapshot";

function record(version: number): PublicationRecord {
  const row = (id: string, provider: string, score: number) => ({
    id, provider, name: "Aster", measured: 2, possible: 2, values: [score, 40],
    participants: [true, true], weightedScore: score === 90 ? 100 : 50,
  });
  const east = row("alpha", "east · max", 90), west = row("beta", "west · max", 90);
  return { version, id: "secret-work", library: "secret-library", publishedAt: "secret-date",
    digest: String(version).repeat(32), snapshot: {
      kind: "matrix", schema: 1, title: "质量 & <script>", mode: "normalized", completeOnly: false,
      columns: [
        { id: "q", label: "Q", unit: null, format: "number", better: "higher", role: "score", weight: 50, range: { min: 0, max: 90 } },
        { id: "t", label: "T", unit: null, format: "number", better: "lower", role: "score", weight: 50, range: { min: 40, max: 40 } },
      ],
      rows: version === 17 ? [east, west, row("before", "east · low", 0)] : [west, east, row("after", "west · low", 0)],
    } };
}

test("poster and table use target display order, competition ranks, public identities and no private envelope", () => {
  const previous = record(17), next = record(18);
  const report = publicationReport(previous, next, compareMatrixPublications(previous, next));
  const svg = publicationPoster(report);
  assert.deepEqual(report.rows.map(r => r.rowId), ["beta", "alpha", "after", "before"]);
  assert.deepEqual(report.rows.map(r => r.afterRank), [1, 1, 3, null]);
  assert.deepEqual(report.rows.map(movement), ["持平", "持平", "本期新增上榜", "本期未上榜"]);
  assert.deepEqual([...svg.matchAll(/data-diff-row="([^"]+)"/g)].map(m => m[1]), report.rows.map(r => r.rowId));
  assert.match(svg, /质量 &amp; &lt;script&gt;/);
  for (const label of ["east · max", "west · max", "east · low", "west · low"]) assert.ok(svg.includes(label));
  assert.doesNotMatch(svg + JSON.stringify(report), /secret-/);
  assert.doesNotMatch(svg, /<script|href=|<image|<foreignObject/);
});

test("poster escapes XML, wraps long identifiers and never invents a zero for a tiny difference", () => {
  const a = record(17), b = record(18);
  const report = publicationReport(a, b, compareMatrixPublications(a, b));
  report.rows[0].rowId = '"><image href="x"/>' + "abcdefghijklmnop".repeat(4) + "END";
  report.rows[0].scoreDelta = 1e-12;
  const svg = publicationPoster(report);
  assert.doesNotMatch(svg, /<image/);
  assert.match(svg, /END<\/text>/);
  assert.match(svg, /\+1e-12/);
});
