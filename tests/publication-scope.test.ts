import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { defaultMatrixAppearance, serializeMatrixDraft } from "../src/shared/matrix-document";
import { buildMatrixPublicationPackage, verifiedPublicProjection } from "../src/shared/matrix-publication-package";
import { publishMatrixDocument, type PublicationRecord, type PublicationSnapshot } from "../src/shared/matrix-publication-snapshot";
import { buildOfflinePublicationPackage } from "../src/shared/offline-publication-package";
import { PublicationScopeError } from "../src/shared/publication-scope";
import { publishRankingBoard } from "../src/shared/ranking-publication-snapshot";

function record(snapshot: PublicationSnapshot): PublicationRecord {
  return { snapshot, version: 17, digest: createHash("sha256").update(JSON.stringify(snapshot)).digest("hex"),
    id: "CANARY_WORK", library: "CANARY_LIBRARY", publishedAt: "CANARY_TIMESTAMP" };
}

const citation = { rowId: "a", columnId: "cost", dataset: "OCR 合成", datasetVersion: "v17",
  sourceUrl: "https://example.org/benchmarks/ocr/v17", handEdited: false };

function matrix() {
  return publishMatrixDocument(serializeMatrixDraft({
    presetId: "custom", appearance: defaultMatrixAppearance, sortByWeighted: true,
    rowIds: ["a", "b"], columnIds: ["cost"], weights: [1], publicMeasurements: [citation],
    spec: { kind: "matrix", title: "OCR / 评测", source: "CANARY", description: "/home/CANARY", referenceUrl: "#",
      measures: [{ label: "成本", unit: "USD/task", format: "number", scale: "linear", reversed: false, better: "lower" }],
      rows: [{ name: "实验室/模型", provider: "合成", group: "甲", values: [0] },
        { name: "隐藏 /home/CANARY", provider: "乙", group: "乙", values: [18], hidden: true }] },
  }));
}

function ranking() {
  return publishRankingBoard({ dataset: { title: "单榜", metric: "USD/1M Tokens", source: "CANARY", sourceUrl: "#",
    sortDirection: "asc", models: [{ rowId: "a", name: "A/B", provider: "合成", endpoint: "API A",
      serviceTier: "standard", score: 0, cost: null, publicApi: true }] } }, false);
}

async function verifyRefusal(snapshot: PublicationSnapshot, location: string) {
  const original = record(snapshot);
  const before = JSON.stringify(original);
  for (const [name, build] of [
    ["复算包", () => buildMatrixPublicationPackage(original)],
    ["离线包", () => buildOfflinePublicationPackage(original)],
    ["快照 JSON", () => verifiedPublicProjection(original, "json")],
  ] as const) {
    await assert.rejects(build(), (error: unknown) => {
      assert.ok(error instanceof PublicationScopeError);
      assert.ok(error.message.startsWith("未生成" + name + "：" + location), error.message);
      assert.doesNotMatch(error.message, /CANARY|\/home|\.svg/);
      return true;
    });
    assert.equal(JSON.stringify(original), before);
  }
}

test("both ZIPs and snapshot JSON block private matrix titles, columns and rows without altering the stored record", async () => {
  for (const title of ["合成 /home/CANARY", "资产：／ｈｏｍｅ／CANARY", "合成 C:\\CANARY", "私有 token=CANARY"]) {
    await verifyRefusal({ ...matrix(), title }, "标题");
  }
  const column = matrix();
  column.columns[0].unit = "../CANARY";
  await verifyRefusal(column, "第 1 列的单位");
  const row = matrix();
  row.rows[0].provider = "图标 assets/CANARY.svg";
  await verifyRefusal(row, "第 1 行的厂商");
});

test("single-board schema 3 shares the same guard, including identity fields and punctuation before paths", async () => {
  await verifyRefusal({ ...ranking(), title: "单榜：/home/CANARY" }, "标题");
  const row = ranking();
  row.rows[0].endpoint = "API：/home/CANARY";
  await verifyRefusal(row, "第 1 行的端点");
});

test("approved units, names and explicitly declared HTTPS sources stay exact; discarded private fields do not block", async () => {
  for (const snapshot of [matrix(), ranking()]) {
    const original = record(snapshot);
    const { body } = await verifiedPublicProjection(original, "json");
    assert.equal(body, JSON.stringify(snapshot));
    for (const build of [buildMatrixPublicationPackage, buildOfflinePublicationPackage]) {
      const bytes = Buffer.from(await build(original));
      assert.ok(bytes.includes(body));
      assert.ok(!bytes.includes("CANARY"));
      if (snapshot.kind === "matrix") {
        assert.ok(bytes.includes("USD/task"));
        assert.ok(bytes.includes(citation.sourceUrl));
      } else assert.ok(bytes.includes("USD/1M Tokens"));
    }
  }
});

test("snapshot JSON checks frozen bytes, not the caller's later title; invalid integrity is not a safe scope alert", async () => {
  const original = record({ ...matrix(), title: "草稿 /home/CANARY" });
  const pending = verifiedPublicProjection(original, "json");
  original.snapshot.title = "公开";
  await assert.rejects(pending, PublicationScopeError);
  await assert.rejects(verifiedPublicProjection(original, "json"), /摘要/);
  const damaged = matrix();
  damaged.rows[0].weightedScore++;
  await assert.rejects(verifiedPublicProjection(record(damaged), "json"), /快照/);
});
