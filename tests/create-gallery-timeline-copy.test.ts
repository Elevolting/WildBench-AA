import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as timelineCopy from "../src/app/builder/chart-library/create-timeline-editable-copy";
const { createGalleryTimelineCopy } = timelineCopy;
import { readStudioTimelineItem, saveStudioTimelineItem, TimelineSaveUnconfirmed,
  verifyStudioTimelineSave } from "../src/app/builder/studio/_matrix/studio-timeline-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { readTimelineSnapshotCodec } from "../src/shared/matrix-timeline-snapshot";
import { timelineMatrixWorkMode } from "../src/shared/matrix-timeline-work";
import { itemsRoute, type Item } from "../src/shared/work-items";

test("real Gallery timeline copy binds selected original series; lost create/edit acknowledgements only cause reads", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-gallery-timeline-copy-"));
  const store = new WorkStore(dir);
  const api = createApi({ version: "test", buildId: "gallery-timeline-copy" }, store);
  const library = libraryIdentity(store).id;
  const at = 0;
  const caption = "作者原值快照（UTC）：不是系统字段" + "甲".repeat(350);
  const point = { name: "同名模型", provider: "同厂" };
  const spec = { kind: "line", title: "合成分列", description: caption, source: "合成资料", referenceUrl: "#",
    x: { label: "原时刻", format: "date", scale: "linear", better: "higher", reversed: false },
    y: { label: "原延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    points: [
      { ...point, series: "甲", x: -3_600_000, y: 12 },
      { ...point, series: "乙", x: at, y: 4 },
      { ...point, series: "甲", x: at, y: 0 },
      { ...point, series: "丙", x: 3_600_000, y: 8 },
    ],
  };
  const raw = JSON.stringify(spec);
  const native: Item = { id: "source-native-time-line", version: 1,
    body: { id: "source-native-time-line", kind: "chart", document: raw } };
  store.save({ id: native.id, body: { ...native.body }, baseVersion: 0, operationId: "source-v1" });
  bindLibrary(library);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const writes: { baseVersion: number; timelineSource?: { firstObservations?: number[] }; body: Item["body"] }[] = [];
  let drop = true, wrongSelection = false, race = false, reads = 0, dropFollowingRead = false, lostReads = 0;
  let fresh = true, loseFreshnessAfterSubmit = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname = url.pathname.slice(apiPrefix.length);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (init?.method === "PUT") {
      assert.equal(headers.get(intervalMatrixWorkHeader), timelineMatrixWorkMode);
      const packet = JSON.parse(String(init.body)) as (typeof writes)[number];
      writes.push(packet);
      if (wrongSelection) {
        wrongSelection = false;
        const forged = { ...packet, timelineSource: { ...packet.timelineSource, firstObservations: [1] } };
        return api.request(url, { ...init, body: JSON.stringify(forged) });
      }
      if (race) {
        race = false;
        store.save({ id: native.id, body: { ...native.body, document: JSON.stringify({ ...spec, title: "另一个页面的 v2" }) },
          baseVersion: 1, operationId: "source-v2" });
      }
      const response = await api.request(url, init);
      if (loseFreshnessAfterSubmit) { loseFreshnessAfterSubmit = false; fresh = false; }
      if (drop) {
        drop = false;
        assert.equal(response.status, 200);
        if (dropFollowingRead) { dropFollowingRead = false; lostReads = 1; }
        throw new Error("synthetic lost PUT acknowledgement");
      }
      return response;
    }
    if (url.pathname.startsWith(itemsRoute + "/work-")) {
      assert.equal(headers.get(intervalMatrixWorkHeader), timelineMatrixWorkMode);
      reads++;
      if (lostReads > 0) { lostReads--; throw new Error("synthetic lost exact head"); }
    }
    return api.request(url, init);
  };
  const keep = () => true;
  const chosen = { library, item: native, utcEpochMs: at, firstObservations: [2] };
  await assert.rejects(createGalleryTimelineCopy({ ...chosen, firstObservations: [3] }, keep), /不是原系列首条记录/);
  await assert.rejects(createGalleryTimelineCopy({ ...chosen, firstObservations: [2, 2] }, keep), /有序且不重复/);
  assert.equal(writes.length, 0);
  wrongSelection = true;
  // The transaction rebuilds even when the target tokens were calculated from valid content.
  await assert.rejects(createGalleryTimelineCopy(chosen, keep), /没有写入/);
  assert.equal(store.get(writes[0].body.id), null);
  const made = await createGalleryTimelineCopy(chosen, keep);
  assert.equal(made.version, 1);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1].timelineSource?.firstObservations, [2]);
  assert.ok(reads >= 2);
  const base = await readStudioTimelineItem(library, made.id);
  const current = readTimelineSnapshotCodec(base.body.document);
  assert.equal(current.draft.spec.description, caption);
  assert.equal(current.capture.utcEpochMs, 0);
  assert.deepEqual(current.capture.rows.map(row => [row.series, row.firstObservation, row.sourceObservation, row.originalValue]), [["乙", 2, 2, 4]]);
  assert.deepEqual(await createGalleryTimelineCopy(chosen, keep), made);
  assert.equal(writes.length, 2);

  const complete = await createGalleryTimelineCopy({ ...chosen, firstObservations: undefined }, keep);
  assert.notEqual(complete.id, made.id);
  assert.deepEqual(await createGalleryTimelineCopy({ ...chosen, firstObservations: [4, 2, 1] }, keep), complete);
  assert.equal(writes.length, 3);
  const all = readTimelineSnapshotCodec((await readStudioTimelineItem(library, complete.id)).body.document);
  assert.deepEqual(all.capture.rows.map(row => [row.series, row.originalValue]), [["甲", 0], ["乙", 4], ["丙", null]]);
  assert.equal(all.draft.rowIds?.[1], current.draft.rowIds?.[0]);

  const next = structuredClone(current);
  next.draft.spec.rows[0].values[0] = 5;
  drop = true;
  const accepted = await saveStudioTimelineItem(library, base, next, "timeline-edit-visible");
  assert.equal(accepted.version, 2);
  const edited = readTimelineSnapshotCodec(accepted.body.document);
  assert.equal(edited.draft.spec.rows[0].values[0], 5);
  assert.equal(edited.capture.rows[0].originalValue, 4);
  assert.equal(writes.length, 4);
  assert.equal(writes[3].timelineSource, undefined);
  assert.deepEqual(await saveStudioTimelineItem(library, accepted, edited, "timeline-no-change"), accepted);
  const bad = structuredClone(edited);
  bad.capture.utcEpochMs = 3_600_000;
  await assert.rejects(saveStudioTimelineItem(library, accepted, bad, "timeline-cannot-stamp"), /不能改写/);
  assert.equal(writes.length, 4);
  assert.equal(store.get(native.id)?.body.document, raw);

  const secondEdit = structuredClone(edited);
  secondEdit.draft.spec.rows[0].values[0] = 7;
  await assert.rejects(verifyStudioTimelineSave(library, accepted, secondEdit, "timeline-double-loss"), TimelineSaveUnconfirmed);
  assert.equal(writes.length, 4); // A read-only check does not initiate a write even on the old head.
  drop = true;
  dropFollowingRead = true;
  await assert.rejects(saveStudioTimelineItem(library, accepted, secondEdit, "timeline-double-loss"), TimelineSaveUnconfirmed);
  assert.equal(writes.length, 5);
  await assert.rejects(verifyStudioTimelineSave(library, accepted, secondEdit, "different-receipt"), TimelineSaveUnconfirmed);
  await assert.rejects(saveStudioTimelineItem(library, accepted, secondEdit, "different-receipt"), /不是本次操作的回执/);
  const reconciled = await verifyStudioTimelineSave(library, accepted, secondEdit, "timeline-double-loss");
  assert.equal(reconciled.version, 3);
  assert.deepEqual(await saveStudioTimelineItem(library, accepted, secondEdit, "timeline-double-loss"), reconciled);
  assert.equal(writes.length, 5);

  const other = { ...chosen, firstObservations: [4] };
  drop = true;
  dropFollowingRead = true;
  loseFreshnessAfterSubmit = true;
  await assert.rejects(createGalleryTimelineCopy(other, () => fresh), /未能核实时序快照/);
  assert.equal(fresh, false);
  assert.equal(writes.length, 6);
  assert.equal(store.get(writes[5].body.id)?.version, 1);
  const verifyOnly = timelineCopy.verifyGalleryTimelineCopy;
  await assert.rejects(verifyOnly(other, keep), /未能核实时序快照/);
  assert.deepEqual(await verifyOnly(other, keep), { id: writes[5].body.id, version: 1 });
  assert.equal(writes.length, 6);

  race = true;
  await assert.rejects(createGalleryTimelineCopy({ ...chosen, firstObservations: [1] }, keep), /没有写入/);
  assert.equal(writes.length, 7);
  assert.equal(store.get(writes[6].body.id), null);
  assert.deepEqual(store.history(made.id).map(row => row.version), [3, 2, 1]);
});
