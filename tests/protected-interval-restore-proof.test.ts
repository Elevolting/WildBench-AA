import assert from "node:assert/strict";
import { test } from "node:test";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { createProtectedIntervalDocument, projectPublicIntervalDocument, serializeProtectedIntervalDocument,
  type ProtectedIntervalDocument } from "../src/shared/charts/protected-interval-document";
import { canAccessProtectedIntervalRevision, verifyProtectedIntervalRestore,
  type VerifiedIntervalRestore } from "../src/shared/charts/protected-interval-restore-proof";
import { serializeChartDocument } from "../src/shared/charts/chart-document";
import { writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";

const originalLibrary = "private-synthetic-old";
const restoredLibrary = "private-synthetic-restored";
const targetId = "protected-chart-synthetic";
const sourceId = "v3-matrix-synthetic";

function fixture() {
  const spec = readChartSpec(JSON.stringify({
    kind: "interval", title: "合成区间", description: "原文", source: "来源", referenceUrl: "#",
    measure: { label: "时延", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    rows: [
      { name: "同名", provider: "同厂", low: -2, value: 0, high: 8, samples: 0, rankRange: "并列 2–4" },
      { name: "同名", provider: "同厂", low: 1, value: 2, high: 8, samples: null, rankRange: "第5-7（开放）" },
    ],
  }));
  if (spec.kind !== "interval") throw new Error("fixture");
  const { payload } = planEditableIntervalMatrixCopy(spec, undefined, (kind, i) => kind + "-restore-synthetic-" + i);
  payload.draft.spec.rows[0] = { ...payload.draft.spec.rows[0], group: "来源组甲", publicApi: false, sourceObservation: 11 };
  payload.draft.spec.rows[1] = { ...payload.draft.spec.rows[1], group: "来源组乙", publicApi: null, sourceObservation: 22 };
  const origin = { library: originalLibrary, id: sourceId, version: 2 };
  const anchor = createProtectedIntervalDocument({ ...payload.draft, intervalTransfer: payload.intervalTransfer },
    origin, payload.draft.rowIds!);
  const edited = structuredClone(anchor);
  edited.document.spec.rows.reverse();
  edited.document.spec.rows[0].value.value = 7;
  const third = structuredClone(edited);
  third.document.spec.rows[1].value.high = 10;
  const chart = (version: number, value: ProtectedIntervalDocument) =>
    ({ id: targetId, version, body: { id: targetId, kind: "chart", document: serializeProtectedIntervalDocument(value) } });
  const sourceRevision = { id: sourceId, version: 2, body: { id: sourceId, kind: "matrix", document: writeIntervalMatrixWorkDocument(payload) } };
  const newSourceHead = {
    ...sourceRevision, version: 3, body: {
      ...sourceRevision.body, document: writeIntervalMatrixWorkDocument({ ...payload, draft: {
        ...payload.draft, spec: { ...payload.draft.spec, title: "来源后来的标题" },
      } }),
    },
  };
  const targetHistory = [chart(1, anchor), chart(2, edited), chart(3, third)];
  const targetHead = targetHistory[2];
  return { anchor, edited, third, chart, newSourceHead, origin,
    evidence: { originalLibrary, restoredLibrary, sourceRevision, targetHistory, targetHead } };
}

test("same-library direct access; independently issued exact new-library restore does not edit archived or live private bytes", () => {
  const { evidence, anchor } = fixture();
  const before = JSON.stringify(evidence);
  assert.equal(canAccessProtectedIntervalRevision(originalLibrary, evidence.targetHead), true);
  assert.equal(canAccessProtectedIntervalRevision(restoredLibrary, evidence.targetHead), false);
  const proof = verifyProtectedIntervalRestore(evidence);
  assert.equal(canAccessProtectedIntervalRevision(restoredLibrary, evidence.targetHead, proof), true);
  assert.equal(canAccessProtectedIntervalRevision("another-restored-library", evidence.targetHead, proof), false);
  assert.equal(canAccessProtectedIntervalRevision(restoredLibrary, evidence.targetHead, { ...proof } as VerifiedIntervalRestore), false);
  assert.equal(canAccessProtectedIntervalRevision(restoredLibrary, evidence.targetHistory[1], proof), false);
  assert.equal(JSON.stringify(evidence), before);
  assert.deepEqual(projectPublicIntervalDocument(anchor).spec.rows.map(row => [row.value, row.samples, row.rankRange]),
    [[0, 0, "并列 2–4"], [2, null, "第5-7（开放）"]]);
});

test("restore cannot use the latest source head, portable JSON, a different exact source, or already edited target as the v1 anchor", () => {
  const { evidence, anchor, edited, chart, newSourceHead } = fixture();
  assert.throws(() => verifyProtectedIntervalRestore({ ...evidence, sourceRevision: newSourceHead }), /原始版本/);
  assert.throws(() => verifyProtectedIntervalRestore({ ...evidence, sourceRevision: { ...newSourceHead, version: 2 } }), /映射|原值/);
  assert.throws(() => verifyProtectedIntervalRestore({ ...evidence, restoredLibrary: originalLibrary }), /旧库和新库/);
  assert.throws(() => verifyProtectedIntervalRestore({ ...evidence, originalLibrary: "wrong-library" }), /原库/);
  const old = evidence.targetHistory[0];
  const publicV1 = { ...old, body: { ...old.body, document: serializeChartDocument(projectPublicIntervalDocument(anchor)) } };
  assert.equal(canAccessProtectedIntervalRevision(originalLibrary, publicV1), false);
  assert.throws(() => verifyProtectedIntervalRestore({ ...evidence, targetHistory: [publicV1, ...evidence.targetHistory.slice(1)] }), /私有区间草案/);
  assert.throws(() => verifyProtectedIntervalRestore({
    ...evidence, targetHistory: [chart(1, edited), ...evidence.targetHistory.slice(1)],
  }), /映射|原值/);
  const sameVisual = structuredClone(anchor);
  const reassigned = "invented-stable-target-id";
  sameVisual.document.spec.rows[0].targetRowId = reassigned;
  sameVisual.privateOrigin.rows[0].targetRowId = reassigned;
  assert.deepEqual(projectPublicIntervalDocument(sameVisual), projectPublicIntervalDocument(anchor));
  assert.throws(() => verifyProtectedIntervalRestore({
    ...evidence, targetHistory: [chart(1, sameVisual), ...evidence.targetHistory.slice(1)],
  }), /映射|原值/);
});

test("proof fails on incomplete, substituted or transiently rebound target history even if its head looks identical", () => {
  const { evidence, edited, third, chart } = fixture();
  const [first, second, last] = evidence.targetHistory;
  for (const targetHistory of [[first, last], [first, last, last], [second, first, last]]) {
    assert.throws(() => verifyProtectedIntervalRestore({ ...evidence, targetHistory }), /完整|v1|断链/);
  }
  const changed = structuredClone(edited);
  changed.privateOrigin.rows[0].originalRankRange = "伪名次";
  assert.throws(() => verifyProtectedIntervalRestore({ ...evidence, targetHistory: [first, chart(2, changed), last] }), /改绑区间来源/);
  for (const tamper of [
    (value: ProtectedIntervalDocument) => { value.privateOrigin.rows[0].group = "其他同名组"; },
    (value: ProtectedIntervalDocument) => { value.privateOrigin.rows[0].sourceObservation = 12; },
    (value: ProtectedIntervalDocument) => { value.privateOrigin.rows[0].publicApi = true; },
    (value: ProtectedIntervalDocument) => { value.privateOrigin.sourceColumns.low = "different-axis"; },
  ]) {
    const rebound = structuredClone(edited);
    tamper(rebound);
    assert.throws(() => verifyProtectedIntervalRestore({
      ...evidence, targetHistory: [first, chart(2, rebound), last],
    }), /改绑区间来源/);
  }
  const sameVersionOtherHead = structuredClone(third);
  sameVersionOtherHead.document.spec.title = "同版不同正文";
  const head = chart(3, sameVersionOtherHead);
  const proof = verifyProtectedIntervalRestore(evidence);
  assert.throws(() => verifyProtectedIntervalRestore({ ...evidence, targetHead: head }), /最后一版正文/);
  assert.equal(canAccessProtectedIntervalRevision(restoredLibrary, head, proof), false);
  const otherTarget = { ...last, id: "different-target", body: { ...last.body, id: "different-target" } };
  assert.equal(canAccessProtectedIntervalRevision(restoredLibrary, otherTarget, proof), false);
  assert.equal(canAccessProtectedIntervalRevision(restoredLibrary, chart(4, third), proof), false);
});
