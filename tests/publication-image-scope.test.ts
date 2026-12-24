import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { enqueuePublication, exportPublicationBatch, runPublicationBatch, type BatchJob } from "../src/shared/publication-batch";
import { publicationNativeSvg, publicationSvgText, rankingImageCaption } from "../src/shared/publication-native-svg";
import { checkImageScope, PublicationScopeError } from "../src/shared/publication-scope";
import { defaultMatrixAppearance, serializeMatrixDraft } from "../src/shared/matrix-document";
import { publishMatrixDocument, type PublicationRecord, type PublicationSnapshot } from "../src/shared/matrix-publication-snapshot";
import { publishRankingBoard } from "../src/shared/ranking-publication-snapshot";
import type { WorkSummary } from "../src/shared/work-library";

function record(id: string, snapshot: PublicationSnapshot): PublicationRecord {
  return { library: "PRIVATE_LIBRARY", id, version: 17, publishedAt: "PRIVATE_TIME", snapshot,
    digest: createHash("sha256").update(JSON.stringify(snapshot)).digest("hex") };
}

function ranking(endpoint = "API A", manual = true) {
  const row = (rowId: string, score: number, point: string, effort: string) => ({
    rowId, name: "晨曦", provider: "合成", endpoint: point, serviceTier: "standard", score, cost: null, publicApi: true,
    originalMeasurement: { score, cost: null, source: "PRIVATE_SOURCE", sourceUrl: "https://example.org/ocr/v17",
      evaluation: { dataset: "合成 OCR", datasetVersion: "公开版", modelVersion: "甲版", reasoningEffort: effort,
        task: "PRIVATE_TASK", date: "2026-12-14", sampleCount: 10 } },
  });
  return publishRankingBoard({ dataset: { title: "榜单", source: "PRIVATE", sourceUrl: "#", metric: "USD/task",
    sortDirection: manual ? "asc" : "desc", ...(manual ? { displayOrder: "manual" } : {}),
    models: [row("a", 90, "API A", "low"), row("b", 0, endpoint, "max"), row("c", 0, "API B", "max"),
      { ...row("hidden", -101, "API：/home/CANARY", "low"), hidden: true }] } }, true);
}

function matrix(title = "榜单") {
  return publishMatrixDocument(serializeMatrixDraft({
    presetId: "synthetic", sortByWeighted: true, weights: [1], rowIds: ["a"], columnIds: ["time"],
    appearance: defaultMatrixAppearance, spec: { kind: "matrix", title, source: "PRIVATE",
      referenceUrl: "#", description: "/home/CANARY", rows: [{ name: "A/B", provider: "合成", group: "甲", values: [0] }],
      measures: [{ label: "时长", unit: "ms", format: "number", scale: "linear", reversed: false, better: "lower" }] },
  }));
}

test("local preview remains readable; every single image export rejects private fields without echo or redaction", () => {
  for (const [snapshot, location] of [[ranking("API：/home/CANARY"), "第 2 行的端点"], [matrix("榜单 /home/CANARY"), "标题"]] as const) {
    const original = record("PRIVATE_WORK", snapshot);
    const before = JSON.stringify(original);
    const preview = publicationNativeSvg(original);
    for (const format of ["svg", "png", "pdf"] as const) {
      assert.throws(() => checkImageScope(original, format), (error: unknown) => {
        assert.ok(error instanceof PublicationScopeError);
        assert.ok(error.message.includes(location));
        assert.doesNotMatch(error.message, /CANARY|PRIVATE|\/home/);
        return true;
      });
    }
    assert.equal(publicationNativeSvg(original), preview);
    assert.equal(JSON.stringify(original), before);
  }
});

test("ranking images distinguish display order from low-first tied competition ranks; only frozen identities supply fonts", () => {
  const snapshot = ranking();
  const original = record("PRIVATE_WORK", snapshot);
  const glyphs = publicationSvgText(original);
  for (const format of ["svg", "png", "pdf"] as const) checkImageScope(original, format);
  for (const theme of ["night", "light"] as const) for (const template of ["compact", "standard"] as const) {
    const svg = publicationNativeSvg(original, [], { theme, template });
    assert.deepEqual([...svg.matchAll(/data-row-id="([^"]+)" data-rank="(\d+)"/g)].map(m => m.slice(1)),
      [["a", "3"], ["b", "1"], ["c", "1"]]);
    assert.match(svg, /手动顺序.*越低越好.*同分同名次/);
    assert.match(svg, /USD\/task: 0/);
    assert.match(svg, /data-public-icon="wildbench-public-mark"/);
    const text = [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map(m => m[1]).join("");
    for (const expected of ["API A", "API B", "standard", "甲版", "推理 low", "推理 max", "显示位置 2"]) {
      assert.ok(text.includes(expected));
      if (!expected.startsWith("显示位置")) assert.ok(glyphs.includes(expected));
    }
    assert.ok(Array.from(text).every(char => glyphs.includes(char)));
    assert.doesNotMatch(svg + glyphs, /CANARY|PRIVATE|hidden|综合分|覆盖/);
  }
  assert.match(rankingImageCaption(ranking("API A", false)), /按成绩排序.*越高越好/);
});

test("a mixed batch checks each frozen body before rendering, skips blocked jobs, and preserves successes on retry", async () => {
  const fixtures = [record("PRIVATE_A", ranking("API：/home/CANARY")), record("PRIVATE_B", matrix()),
    record("PRIVATE_C", matrix("标题：/home/CANARY")), record("PRIVATE_D", ranking())];
  const summary = (r: PublicationRecord): WorkSummary => ({ id: r.id, title: "同名", version: 18, kind: r.snapshot.kind,
    updatedAt: "", count: 3, trashed: false, lastOpened: null });
  assert.throws(() => enqueuePublication([], { ...summary(fixtures[0]), kind: "matrix" }, fixtures[0], ["bars"]));
  const queue = fixtures.reduce((jobs, r) => enqueuePublication(jobs, summary(r), r, ["bars", "table"]), [] as BatchJob[]);
  const reads: number[] = [], renders: string[] = [];
  const options = {
    library: "PRIVATE_LIBRARY", active: () => true, update: () => {},
    read: async (job: BatchJob) => { reads.push(job.ordinal); return fixtures[job.sourceSlot - 1]; },
    render: async (r: PublicationRecord) => {
      renders.push(r.id);
      return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), new Uint8Array(32)], { type: "image/png" });
    },
  };
  const first = await runPublicationBatch(queue, options);
  const retry = await runPublicationBatch(first, options);
  assert.deepEqual(reads, [1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 5, 6]);
  assert.deepEqual(renders, ["PRIVATE_B", "PRIVATE_B", "PRIVATE_D", "PRIVATE_D"]);
  for (const [i, job] of retry.entries()) {
    if ([1, 3].includes(job.sourceSlot)) {
      assert.equal(job.status, "failed");
      assert.match(job.error!, job.sourceSlot === 1 ? /第 2 行的端点/ : /标题/);
      assert.equal(job.result, undefined);
    } else {
      assert.equal(job.status, "success");
      assert.equal(job.result, first[i].result);
    }
  }
  const zip = await exportPublicationBatch(retry);
  assert.doesNotMatch(Buffer.from(zip.bytes).toString(), /PRIVATE|CANARY|\/home|同名/);
  const swapped = await runPublicationBatch([queue[2]], { ...options, read: async () => ({ ...fixtures[1], snapshot: ranking() }) });
  assert.equal(swapped[0].status, "failed");
  assert.equal(renders.length, 4);
});
