import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildMatrixPublicationPackage } from "../src/shared/matrix-publication-package";
import { defaultMatrixAppearance, serializeMatrixDraft, type MatrixDraft } from "../src/shared/matrix-document";
import { publishMatrixDocument, type PublicationRecord } from "../src/shared/matrix-publication-snapshot";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

function fixture(): PublicationRecord {
  const q = { label: "质量", format: "number", unit: "分", better: "higher", scale: "linear", reversed: false } as const;
  function row(name: string, values: (number | null)[], hidden = false) {
    return { name, provider: "隔离厂商", group: "CANARY_PRIVATE_GROUP", values, hidden };
  }
  const input: MatrixDraft = {
    presetId: "not-published", sortByWeighted: true, weights: [50, 50], completeOnly: false,
    columnIds: ["q", "t"], rowIds: ["max", "low", "private-hidden-id"],
    appearance: defaultMatrixAppearance,
    spec: { kind: "matrix", title: "复算榜", source: "CANARY_PRIVATE_SOURCE", referenceUrl: "#", description: "CANARY_SECRET_DESC",
      measures: [q, { ...q, label: "耗时", unit: "ms", better: "lower" }],
      rows: [row("=1+2", [90, 100]), row("中文", [0, null]), row("CANARY_HIDE_ME", [999999, -1000], true)] },
  };
  const snapshot = publishMatrixDocument(serializeMatrixDraft(input));
  return { library: "CANARY_LIBRARY", id: "private-work-id", publishedAt: "CANARY_DATE", version: 17,
    digest: hash(JSON.stringify(snapshot)), snapshot };
}

function readLocalHeaders(payload: Uint8Array) {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const files = new Map<string, string>();
  let off = 0;
  while (view.getUint32(off, true) === 0x04034b50) {
    assert.equal(view.getUint16(off + 8, true), 0);
    const length = view.getUint32(off + 18, true);
    const nameLength = view.getUint16(off + 26, true);
    assert.equal(view.getUint16(off + 28, true), 0);
    const name = decoder.decode(payload.slice(off + 30, off + 30 + nameLength));
    off += 30 + nameLength;
    assert.ok(!files.has(name));
    files.set(name, decoder.decode(payload.slice(off, off + length)));
    off += length;
  }
  assert.equal(view.getUint32(off, true), 0x02014b50);
  const end = payload.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), files.size);
  assert.equal(view.getUint32(end + 16, true), off);
  return files;
}

test("matrix package uses five fixed paths, verified frozen JSON bytes, protected CSV and no library/draft details", async () => {
  const record = fixture();
  const bytes = await buildMatrixPublicationPackage(record);
  assert.deepEqual(bytes, await buildMatrixPublicationPackage(record));
  const files = readLocalHeaders(bytes);
  assert.deepEqual([...files.keys()], ["publication.json", "rankings.csv", "methodology.md", "sources.json", "SHA256SUMS"]);
  assert.equal(files.get("publication.json"), JSON.stringify(record.snapshot));
  assert.equal(files.get("rankings.csv"), [
    '"position","row_id","name","provider","weighted_score","measured","possible","q","t"',
    '1,"max","\'=1+2","隔离厂商",100,2,2,90,100',
    '2,"low","中文","隔离厂商",0,1,2,0,',
    "",
  ].join("\r\n"));
  for (const [name, data] of files) {
    assert.doesNotMatch(data, /CANARY_|private-work-id|private-hidden-id|999999|workspace\.sqlite/);
    if (name !== "SHA256SUMS") assert.ok(files.get("SHA256SUMS")?.includes(hash(data) + "  " + name + "\n"));
  }
  assert.deepEqual(JSON.parse(files.get("sources.json")!), { schema: 1, sourceKind: "local-matrix-publication", version: 17,
    snapshotSha256: record.digest, citations: [], citationStatus: "not-frozen-in-snapshot-schema-1" });
});

test("matrix package rejects wrong revision/digest and typed hidden metadata injected into the snapshot", async () => {
  const record = fixture();
  await assert.rejects(buildMatrixPublicationPackage({ ...record, digest: "0".repeat(64) }), /摘要/);
  await assert.rejects(buildMatrixPublicationPackage({ ...record, version: -1 }), /版本/);
  const injected = { ...record.snapshot, hiddenPayload: "false-private-injection" };
  await assert.rejects(buildMatrixPublicationPackage({ ...record, snapshot: injected, digest: hash(JSON.stringify(injected)) }), /快照/);
});

test("the verified JSON bytes also supply CSV when the caller mutates its snapshot during hashing", async () => {
  const record = fixture();
  const pending = buildMatrixPublicationPackage(record);
  record.snapshot.rows[0].name = "CANARY_MUTATION_IN_FLIGHT";
  const files = readLocalHeaders(await pending);
  assert.doesNotMatch(files.get("rankings.csv")!, /CANARY_MUTATION_IN_FLIGHT/);
  assert.equal(JSON.parse(files.get("publication.json")!).rows[0].name, "=1+2");
});
