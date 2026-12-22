import assert from "node:assert/strict";
import { test } from "node:test";
import { createProtectedLinkedSaveGate, linkedGalleryCoordinateIssue, prepareProtectedLinkedEdit, protectedLinkedEditGroups }
  from "../src/app/builder/chart-library/protected-linked-editor-draft";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { createProtectedLinkedDocument, projectPublicLinkedDocument, readProtectedLinkedDocument, serializeProtectedLinkedDocument }
  from "../src/shared/charts/protected-linked-document";
import { makeLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument } from "../src/shared/matrix-linked-work";

async function fixture(scale: "linear" | "log" = "linear") {
  const row = { name: "同名档位", provider: "同厂" };
  const raw = JSON.stringify({
    kind: "linked", title: "原档位图", description: "保留原作者文本。", source: "原出处", referenceUrl: "#",
    x: { label: "时延", unit: "ms", format: "number", better: "lower", scale, reversed: true },
    y: { label: "质量", unit: "分", format: "number", better: "higher", scale: "linear", reversed: false },
    points: [
      { ...row, series: "原明示", x: 3, y: 0, order: 0, samples: 0 },
      { ...row, series: "原隐式", x: 8, y: 0 },
      { ...row, series: "原明示", x: 3, y: 0, order: -2 },
      { ...row, series: "原隐式", x: 1, y: 0, samples: 0 },
    ],
  });
  const library = "private-original-workspace";
  const source = await makeLinkedMatrixWorkDocument({ library, id: "original-native-work", version: 2, raw }, [0, 1, 2, 3]);
  const document = await createProtectedLinkedDocument({ library, id: "original-matrix-work", version: 4,
    raw: writeLinkedMatrixWorkDocument(source) }, source.draft.rowIds!);
  return { document, wire: serializeProtectedLinkedDocument(document) };
}

test("linked native editor binds same-name coordinates by target point and retains both original order policies and missingness", async () => {
  const { document, wire } = await fixture();
  const groups = protectedLinkedEditGroups(document);
  assert.deepEqual(groups.map(group => [group.name, group.explicitOrder, group.points.map(p => p.sourceObservation)]),
    [["原明示", true, [3, 1]], ["原隐式", false, [2, 4]]]);
  const target = groups[0].points[0].targetPointId;
  const made = prepareProtectedLinkedEdit(wire, new Map([[target, { x: "４.０", y: "0" }]]));
  if (made.kind !== "ready") assert.fail(JSON.stringify(made));
  const edited = readProtectedLinkedDocument(made.wire);
  assert.deepEqual(edited.privateOrigin, document.privateOrigin);
  assert.equal(edited.document.description, document.document.description);
  assert.equal(edited.document.source, document.document.source);
  assert.deepEqual(edited.document.x, document.document.x);
  assert.deepEqual(edited.document.y, document.document.y);
  assert.deepEqual(projectPublicLinkedDocument(edited).points.map(p => [p.x, p.y, p.samples, p.order]),
    [[3, 0, 0, 0], [8, 0, undefined, undefined], [4, 0, undefined, -2], [1, 0, 0, undefined]]);
  assert.equal(serializeProtectedLinkedDocument(document), wire);
  assert.throws(() => readChartDocument(made.wire), /kind/);

  for (const value of ["", "-0", "−0.00", "NaN", "Inf", "2 ms", "4%", "1e999", "1e-999", "1,000"]) {
    assert.equal(prepareProtectedLinkedEdit(wire, new Map([[target, { x: value }]])).kind, "invalid", value);
    assert.notEqual(linkedGalleryCoordinateIssue(value, document.document.x), "");
  }
  assert.deepEqual(prepareProtectedLinkedEdit(wire, new Map([[target, { x: "3.00", y: "０.０" }]])), { kind: "unchanged" });
  assert.equal(prepareProtectedLinkedEdit(wire, new Map([[target + "-foreign", { x: "4" }]])).kind, "invalid");
  assert.equal(prepareProtectedLinkedEdit(wire, new Map([[target, { x: "4", order: "1" }]])).kind, "invalid");

  const logged = await fixture("log");
  const row = logged.document.document.points[0].targetPointId;
  assert.equal(prepareProtectedLinkedEdit(logged.wire, new Map([[row, { x: "1e-16" }]])).kind, "invalid");
  assert.equal(prepareProtectedLinkedEdit(logged.wire, new Map([[row, { x: "1e-15" }]])).kind, "ready");
});

test("the native editor gate calls save zero times for invalid and numerically unchanged drafts, once per in-flight valid draft", async () => {
  const { document, wire } = await fixture();
  const row = document.document.points[0].targetPointId;
  const gate = createProtectedLinkedSaveGate();
  let resolve!: (accepted: boolean) => void;
  const packets: string[] = [];
  const save = (full: string) => { packets.push(full); return new Promise<boolean>(done => { resolve = done; }); };
  assert.equal((await gate.apply(wire, new Map(), save)).kind, "unchanged");
  assert.equal((await gate.apply(wire, new Map([[row, { y: "0.0" }]]), save)).kind, "unchanged");
  assert.equal((await gate.apply(wire, new Map([[row, { x: "-" }]]), save)).kind, "invalid");
  assert.equal(packets.length, 0);
  const edited = new Map([[row, { x: "4", y: "0" }]]);
  const pending = gate.apply(wire, edited, save);
  assert.equal(gate.busy(), true);
  assert.deepEqual(await gate.apply(wire, edited, save), { kind: "busy" });
  assert.equal(packets.length, 1);
  assert.deepEqual(readProtectedLinkedDocument(packets[0]).privateOrigin, document.privateOrigin);
  resolve(false);
  assert.deepEqual(await pending, { kind: "unconfirmed" });
  assert.equal(gate.busy(), false);
  assert.equal(edited.get(row)?.x, "4");
  const second = gate.apply(wire, edited, save);
  resolve(true);
  assert.deepEqual(await second, { kind: "confirmed" });
  assert.equal(packets.length, 2);
});
