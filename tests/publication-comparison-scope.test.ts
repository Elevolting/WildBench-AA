import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { publicationPoster, publicationReport } from "../src/app/builder/studio/publication-poster";
import { compareMatrixPublications } from "../src/shared/matrix-publication-diff";
import { defaultMatrixAppearance, serializeMatrixDraft } from "../src/shared/matrix-document";
import { publishMatrixDocument, type PublicationRecord, type PublicationSnapshot } from "../src/shared/matrix-publication-snapshot";
import { checkComparisonScope, PublicationScopeError } from "../src/shared/publication-scope";
import { publishRankingBoard } from "../src/shared/ranking-publication-snapshot";

function record(snapshot: PublicationSnapshot, version: number): PublicationRecord {
  return { library: "CANARY_LIBRARY", id: "CANARY_WORK", publishedAt: "CANARY_TIMESTAMP",
    digest: createHash("sha256").update(JSON.stringify(snapshot)).digest("hex"), snapshot, version };
}

function matrix(title: string, version: number) {
  return record(publishMatrixDocument(serializeMatrixDraft({
    presetId: "custom", appearance: defaultMatrixAppearance, sortByWeighted: true,
    rowIds: ["a"], columnIds: ["cost"], weights: [1],
    publicMeasurements: [{ rowId: "a", columnId: "cost", dataset: "OCR", datasetVersion: "v1",
      sourceUrl: "https://example.org/benchmarks/ocr", handEdited: false }],
    spec: { kind: "matrix", title, source: "CANARY", description: "/home/CANARY", referenceUrl: "#",
      measures: [{ label: "成本", unit: "USD/task", format: "number", scale: "linear", reversed: false, better: "lower" }],
      rows: [{ name: "A/B", provider: "合成", group: "甲", values: [0] }] },
  })), version);
}

function ranking(title: string, version: number, oldEndpoint = "API A") {
  const model = (rowId: string, endpoint: string, score: number) =>
    ({ rowId, name: "模型", provider: "合成", endpoint, score, cost: null, publicApi: true });
  return record(publishRankingBoard({ dataset: { title, metric: "USD/1M Tokens", source: "CANARY", sourceUrl: "#",
    sortDirection: "asc", models: [model("a", "API B", 0),
      version === 17 ? model("exited", oldEndpoint, 1) : model("entered", "API C", 2)] } }, false), version);
}

function refuse(a: PublicationRecord, b: PublicationRecord, at: string) {
  const original = JSON.stringify([a, b]);
  const preview = publicationReport(a, b, compareMatrixPublications(a, b));
  const prior = JSON.stringify(preview);
  for (const [mode, caption] of [["changes", "升降表 JSON"], ["poster", "更新海报 SVG"]] as const) {
    assert.throws(() => checkComparisonScope(a, b, mode), (error: unknown) => {
      assert.ok(error instanceof PublicationScopeError);
      assert.ok(error.message.startsWith("未生成" + caption + "：" + at), error.message);
      assert.doesNotMatch(error.message, /CANARY|\/home/);
      return true;
    });
  }
  assert.equal(JSON.stringify(preview), prior);
  assert.equal(JSON.stringify([a, b]), original);
}

test("both comparison downloads check each original snapshot even when the poster paints only the target title", () => {
  for (const make of [matrix, ranking]) {
    const a = make("榜单：/home/CANARY", 17);
    const b = make("榜单", 18);
    refuse(a, b, "基准版 v17 · 标题");
    refuse(b, a, "目标版 v17 · 标题");
  }
});

test("comparison reports an exited row at the original index, never its new position after joining", () => {
  const a = ranking("单榜", 17, "API：/home/CANARY"), b = ranking("单榜", 18);
  assert.equal(compareMatrixPublications(a, b).rows[2].kind, "exited");
  refuse(a, b, "基准版 v17 · 第 2 行的端点");
});

test("clean comparison artifacts stay byte-identical; mismatched pairs never receive a scope-success result", () => {
  for (const make of [matrix, ranking]) {
    const a = make("公开", 17), b = make("公开", 18);
    const report = publicationReport(a, b, compareMatrixPublications(a, b));
    const changes = JSON.stringify(report), poster = publicationPoster(report);
    checkComparisonScope(a, b, "changes");
    checkComparisonScope(a, b, "poster");
    assert.equal(JSON.stringify(report), changes);
    assert.equal(publicationPoster(report), poster);
    assert.doesNotMatch(changes + poster, /CANARY/);
    for (const invalid of [{ ...b, id: "other" }, { ...b, library: "other" }, a, { ...b, digest: "?" }]) {
      assert.throws(() => checkComparisonScope(a, invalid, "changes"), /重新核对两个发布版本/);
    }
  }
});
