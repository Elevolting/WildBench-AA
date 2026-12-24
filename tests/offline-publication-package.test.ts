import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { defaultMatrixAppearance, serializeMatrixDraft, type MatrixDraft } from "../src/shared/matrix-document";
import { publishMatrixDocument, type PublicationSnapshot, type PublicationRecord } from "../src/shared/matrix-publication-snapshot";
import { buildMatrixPublicationPackage } from "../src/shared/matrix-publication-package";
import { offlineAnalysis, tierComparison } from "../src/shared/offline-analysis";
import { buildOfflinePublicationPackage } from "../src/shared/offline-publication-package";
import { publishRankingBoard } from "../src/shared/ranking-publication-snapshot";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function record(snapshot: PublicationSnapshot, version = 17): PublicationRecord {
  return { snapshot, version, digest: hash(JSON.stringify(snapshot)),
    library: "CANARY_LIBRARY", id: "CANARY_ID", publishedAt: "CANARY_TIMESTAMP" };
}

function matrix(sources = true): MatrixDraft {
  const score = { label: "质量", unit: "分", format: "number", scale: "linear", reversed: false, better: "higher" } as const;
  const citation = { rowId: "east", columnId: "q", dataset: "公开 OCR", datasetVersion: "17",
    sourceUrl: "https://example.org/measurements/17", handEdited: false };
  const row = (name: string, values: (number | null)[], hidden = false) =>
    ({ name, provider: "合成", group: "CANARY_GROUP", values, hidden });
  return {
    presetId: "CANARY_PRESET", appearance: defaultMatrixAppearance, sortByWeighted: true,
    rowIds: ["east", "west", "south", "CANARY_HIDDEN"], columnIds: ["q", "t", "price"], weights: [50, 50, 0],
    ...(sources ? { publicMeasurements: [citation, { ...citation, rowId: "CANARY_HIDDEN", dataset: "CANARY_DATA" }] } : {}),
    artwork: { logos: ["data:image/png;base64,Q0FOQVJZ"], entries: [{ name: "甲", provider: "合成", logo: 0, color: "#ab3c4f" }] },
    spec: { kind: "matrix", title: "合成 <三项> & 评测", source: "CANARY_SOURCE", description: "/home/CANARY", referenceUrl: "#",
      measures: [score, { ...score, label: "耗时", unit: "ms", better: "lower" },
        { ...score, label: "成本", unit: "USD/task", better: "lower" }],
      rows: [row("甲", [90, 100, 0]), row("乙", [80, 80, null]), row("丙", [70, 120, 30]),
        row("CANARY_NAME", [999991, 0, 1], true)] },
  };
}
const publish = (draft: MatrixDraft) => publishMatrixDocument(serializeMatrixDraft(draft));

// Read the stored file bytes independently; a valid-looking HTML page alone
// must not mask private fields in a sibling CSV, source file or ZIP metadata.
function readArchive(input: Uint8Array) {
  const bytes = Buffer.from(input);
  const files = new Map<string, string>();
  assert.doesNotMatch(bytes.toString(), /CANARY|\/home\/|#ab3c4f|data:image|Q0FOQVJZ|999991/);
  let p = 0;
  while (bytes.readUInt32LE(p) === 0x04034b50) {
    const length = bytes.readUInt32LE(p + 18), nameLength = bytes.readUInt16LE(p + 26);
    assert.equal(bytes.readUInt16LE(p + 8), 0);
    assert.equal(bytes.readUInt16LE(p + 28), 0);
    const name = bytes.toString("utf8", p + 30, p + 30 + nameLength);
    assert.ok(!files.has(name));
    p += 30 + nameLength;
    files.set(name, bytes.toString("utf8", p, p + length));
    p += length;
  }
  assert.equal(bytes.readUInt32LE(p), 0x02014b50);
  assert.deepEqual([...files.keys()], ["publication.json", "rankings.csv", "methodology.md", "sources.json", "index.html", "SHA256SUMS"]);
  assert.equal(files.get("SHA256SUMS"), [...files].slice(0, 5).map(([name, body]) => hash(body) + "  " + name + "\n").join(""));
  const html = files.get("index.html")!;
  assert.match(html, /default-src 'none'/);
  assert.match(html, /connect-src 'none'/);
  const scripts = [...html.matchAll(/<script>([^]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  const scriptHash = createHash("sha256").update(scripts[0][1]).digest("base64");
  assert.ok(html.includes("script-src 'sha256-" + scriptHash + "';"));
  assert.doesNotMatch(html, /<(?:form|a|img|link|iframe|object)\b|(?:src|href|action)=/i);
  assert.match(files.get("methodology.md")!, /index\.html[^]*本包五/);
  return files;
}

test("offline matrix keeps the exact v17 roster, original data, public sources and five checksums after a v18 edit", async () => {
  const draft = matrix();
  const old = record(publish(draft));
  const bytes = await buildOfflinePublicationPackage(old);
  draft.spec.rows[0].values[0] = 71;
  draft.publicMeasurements![0].datasetVersion = "18";
  const next = record(publish(draft), 18);
  assert.notDeepEqual(next.snapshot.rows.map(r => r.id), old.snapshot.rows.map(r => r.id));
  assert.deepEqual(await buildOfflinePublicationPackage(old), bytes);
  const files = readArchive(bytes);
  assert.equal(files.get("publication.json"), JSON.stringify(old.snapshot));
  assert.equal(hash(files.get("publication.json")!), old.digest);
  assert.deepEqual(JSON.parse(files.get("sources.json")!).citations.map((c: { datasetVersion: string }) => c.datasetVersion), ["17"]);
  const html = files.get("index.html")!;
  assert.match(html, /合成 &lt;三项&gt; &amp; 评测/);
  assert.match(html, /https:\/\/example\.org\/measurements\/17/);
  assert.ok(html.includes('data-digest="' + old.digest + '"'));
  assert.deepEqual([...html.matchAll(/<tr data-row-id="([^"]+)"/g)].map(m => m[1]), ["east", "west", "south"]);
  assert.deepEqual(old.snapshot.rows.map(r => r.weightedScore), [75, 75, 0]);
  assert.match(html, /data-raw="0">0/);
  assert.match(html, /data-raw="">缺测/);
});

test("offline schema 1 does not backfill citations, even if the caller changes the record during digesting", async () => {
  const old = record(publish(matrix(false)));
  const pending = buildOfflinePublicationPackage(old);
  old.snapshot.rows[0].name = "CANARY_POST_EDIT";
  old.version = 18;
  const files = readArchive(await pending);
  const sources = JSON.parse(files.get("sources.json")!);
  assert.equal(sources.version, 17);
  assert.equal(sources.citationStatus, "not-frozen-in-snapshot-schema-1");
  assert.deepEqual(sources.citations, []);
});

test("a ranking keeps display order separate from score order and binds same-name rows by public ID", async () => {
  const model = (rowId: string, endpoint: string, serviceTier: string, score: number, hidden = false) =>
    ({ rowId, name: "同名", provider: "合成", endpoint, serviceTier, score, cost: null, publicApi: null, hidden });
  const snapshot = publishRankingBoard({ dataset: { title: "公开榜", metric: "耗时 ms", displayOrder: "manual",
    source: "CANARY_SOURCE", sourceUrl: "#", sortDirection: "asc",
    models: [model("east-max", "API A", "max", 91), model("hidden", "CANARY_HIDDEN", "low", 1, true),
      model("east-low", "API A", "low", 0), model("west-max", "API B", "max", 91)] } }, false);
  const files = readArchive(await buildOfflinePublicationPackage(record(snapshot)));
  assert.deepEqual(JSON.parse(files.get("publication.json")!), snapshot);
  const html = files.get("index.html")!;
  assert.deepEqual([...html.matchAll(/<tr data-row-id="([^"]+)"[^>]+data-rank="(\d+)"/g)].map(m => m.slice(1)),
    [["east-max", "2"], ["east-low", "1"], ["west-max", "2"]]);
  assert.match(html, /API A · max/);
  assert.match(html, /API A · low/);
  assert.match(html, /API B · max/);
});

test("offline refuses private paths even in structurally public captions without echoing or rewriting them", async () => {
  const draft = matrix(false);
  for (const sample of ["标题 /home/CANARY", "地址：/mnt/CANARY", "图标 C:\\Users\\CANARY",
    "file:///CANARY", "图标 assets/CANARY.svg", "data:image/png;base64,Q0FOQVJZ", "内网 192.168.9.4",
    "测试 token=CANARY", "全角 ／ｈｏｍｅ／CANARY", "地址 %2Ftmp%2FCANARY"]) {
    draft.spec.title = sample;
    const old = record(publish(draft));
    const before = JSON.stringify(old);
    await assert.rejects(buildOfflinePublicationPackage(old), (e: Error) => {
      assert.match(e.message, /未生成离线包：标题/);
      assert.ok(!e.message.includes(sample));
      assert.doesNotMatch(e.message, /CANARY/);
      return true;
    });
    assert.equal(JSON.stringify(old), before);
  }
  draft.spec.title = "公开";
  draft.spec.measures[0].unit = "../CANARY";
  await assert.rejects(buildOfflinePublicationPackage(record(publish(draft))), /第 1 列的单位/);
  draft.spec.measures[0].unit = "USD/1M Tokens";
  draft.spec.rows[0].provider = "厂商 /workspace/CANARY";
  await assert.rejects(buildOfflinePublicationPackage(record(publish(draft))), /第 1 行的厂商/);
});

test("offline blocks mismatched hashes, non-public structures, changed scores, and invalid citations", async () => {
  const old = record(publish(matrix()));
  await assert.rejects(buildOfflinePublicationPackage({ ...old, digest: "0".repeat(64) }), /摘要/);
  await assert.rejects(buildOfflinePublicationPackage({ ...old, version: 0 }), /版本/);
  const extra = { ...old.snapshot, artwork: "CANARY" };
  await assert.rejects(buildOfflinePublicationPackage(record(extra)), /快照/);
  const changed = structuredClone(old.snapshot);
  changed.rows[0].weightedScore++;
  await assert.rejects(buildOfflinePublicationPackage(record(changed)), /快照/);
  old.snapshot.citations![0].sourceUrl = "https://example.org/private/CANARY";
  await assert.rejects(buildOfflinePublicationPackage(record(old.snapshot)), /公开 HTTPS/);
});

test("standard recomputation never acquires the offline entry or its five-file instructions", async () => {
  const bytes = await buildMatrixPublicationPackage(record(publish(matrix())));
  const text = Buffer.from(bytes).toString();
  assert.match(text, /本包四个/);
  assert.doesNotMatch(text, /index\.html|本包五/);
});

test("offline formula uses the entire frozen range and visible row's original attribution; zero does not become a missing score", async () => {
  const draft = matrix();
  const snapshot = publish(draft);
  const a = offlineAnalysis(snapshot, "east");
  const b = offlineAnalysis(snapshot, "west");
  const c = offlineAnalysis(snapshot, "south");
  assert.match(a, /data-result="75"/);
  assert.match(a, /data-analysis-column="q" data-value="90" data-weight="50" data-better="higher" data-min="70" data-max="90" data-normalized="100" data-contribution="50"/);
  assert.match(a, /data-analysis-column="t" data-value="100" data-weight="50" data-better="lower" data-min="80" data-max="120" data-normalized="50" data-contribution="25"/);
  assert.match(a, /公开 OCR · 版本 17 · 手改：否/);
  assert.match(a, /data-analysis-column="price" data-value="0" data-weight="0"/);
  assert.match(b, /data-result="75"/);
  assert.match(b, /data-analysis-column="price" data-value="" data-weight="0"/);
  assert.match(b, /缺测/);
  assert.doesNotMatch(b, /公开 OCR/);
  assert.match(c, /data-result="0"/);
  assert.equal(tierComparison(snapshot, "east").id, null);
  assert.throws(() => offlineAnalysis(snapshot, "missing"), /不属于/);
  const exported = async () => readArchive(await buildOfflinePublicationPackage(record(publish(draft)))).get("index.html")!;
  const page = await exported();
  draft.spec.title = "公开 <例> & 乙";
  const other = await exported();
  assert.notEqual(page, other);
  const script = (html: string) => /<script>([^]*?)<\/script>/.exec(html)?.[1];
  assert.equal(script(page), script(other));
  assert.ok(page.includes(a) && page.includes(b) && page.includes(c));
});

test("formula preserves partial coverage, a constant column, a measured zero, and unnormalized input", () => {
  const draft = matrix(false);
  draft.spec.rows[0].values = [0, null, 0];
  draft.spec.rows[1].values = [0, 30, null];
  draft.spec.rows[2].values = [0, 70, 5];
  const normalized = offlineAnalysis(publish(draft), "east");
  assert.match(normalized, /覆盖 1\/2/);
  assert.match(normalized, /同值列按 100 分计/);
  assert.match(normalized, /缺测，不计入分母/);
  assert.match(normalized, /data-result="100"/);
  draft.spec.measures[1].better = "higher";
  const raw = offlineAnalysis(publish(draft), "east");
  assert.match(raw, /data-result="0"/);
  assert.match(raw, /按原值计分/);
  assert.doesNotMatch(raw, /同值列/);
});

test("offline max and low are paired within one public identity only, independently of position", () => {
  const synthetic = (id: string, endpoint: string, reasoningEffort?: string, modelVersion = "rev2", serviceTier = "standard") =>
    ({ id, name: "同名", provider: "合成", endpoint, modelVersion, serviceTier, reasoningEffort,
      values: [10], participants: [true], weightedScore: 10, measured: 1, possible: 1 });
  const snapshot: PublicationSnapshot = {
    schema: 3, kind: "ranking", mode: "raw", completeOnly: false, displayOrder: "manual",
    topN: 0, title: "质量", includePublicSources: false, citations: [],
    columns: [{ id: "score", label: "质量", format: "number", role: "score", better: "higher", weight: 1, range: null, unit: null }],
    rows: [synthetic("a1", "API A", "max"), synthetic("b1", "API B", "low"), synthetic("a0", "API A", "low")]
  };
  assert.equal(tierComparison(snapshot, "a1").id, "a0");
  snapshot.rows.reverse();
  assert.equal(tierComparison(snapshot, "a0").id, "a1");
  assert.equal(tierComparison(snapshot, "a1").id, "a0");
  snapshot.rows.shift();
  snapshot.rows.push(synthetic("other-version", "API A", "low", "rev1"),
    synthetic("other-service", "API A", "low", "rev2", "other"),
    synthetic("low-label", "API A", undefined, "rev2", "low"));
  assert.equal(tierComparison(snapshot, "a1").id, null);
  assert.match(tierComparison(snapshot, "a1").reason, /缺少 low/);
  assert.equal(tierComparison(snapshot, "low-label").id, null);
  snapshot.rows.push(synthetic("a0", "API A", "low"), synthetic("a00", "API A", "low"));
  for (const id of ["a0", "a1", "a00"]) {
    assert.equal(tierComparison(snapshot, id).id, null);
    assert.match(tierComparison(snapshot, id).reason, /无法唯一/);
  }
});
