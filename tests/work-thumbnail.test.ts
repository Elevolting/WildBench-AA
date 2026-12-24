import assert from "node:assert/strict";
import { test } from "node:test";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { readThumbnail, thumbnailData, type ThumbnailTarget } from "../src/app/builder/studio/work-thumbnail-data";
import { legacyFixtures } from "../src/shared/work-fixtures";

const target: ThumbnailTarget = { library: "isolated", id: "A", version: 1, kind: "ranking" };
function ranking(id: string, score: number) {
  const body = JSON.parse(legacyFixtures()[0].raw).boards[0];
  body.id = id;
  body.dataset.sortDirection = "asc";
  body.dataset.models = [0, score, 5, -42].map((value, i) => ({
    rowId: "r" + i, name: "row" + i, provider: "QA", score: value, cost: null, publicApi: null, hidden: i === 3,
  }));
  return JSON.stringify({ id, version: 1, body });
}

test("thumbnail: same title never substitutes a sibling, wrong type, or stale content", () => {
  const a = ranking("A", -5);
  const b = ranking("B", 82);
  const preview = thumbnailData(target, a);
  assert.deepEqual(preview.rows.map(row => [row.value, row.position]), [[-5, 0], [0, 0.5], [5, 1]]);
  assert.deepEqual(thumbnailData({ ...target, id: "B" }, b).rows.map(row => row.value), [0, 5, 82]);
  assert.throws(() => thumbnailData(target, b));
  assert.throws(() => thumbnailData({ ...target, kind: "chart" }, a));
  assert.throws(() => thumbnailData({ ...target, version: 2 }, a));
  assert.throws(() => thumbnailData(target, JSON.stringify({ ...JSON.parse(a), body: JSON.parse(b).body })));
});

test("thumbnail: weighted matrix uses the Studio publication and omits hidden or ineligible rows", () => {
  const document = legacyFixtures()[2].raw;
  const body = { id: target.id, kind: "matrix", document };
  const preview = thumbnailData({ ...target, kind: "matrix" }, JSON.stringify({ id: target.id, version: 1, body }));
  assert.deepEqual(preview.rows.map(row => row.name), ["Complete"]);
  assert.equal(preview.rows[0].value, (0 + 82 + 91.2) / 3);
});

test("thumbnail: chart selection, metric, zero, null and theme come from the saved document", () => {
  const chart = JSON.parse(JSON.parse(legacyFixtures()[3].raw).document);
  chart.measures.push({ ...chart.measures[0], label: "M2" });
  chart.libraryAppearance.metricLabel = "M2";
  chart.rows[0].values.push(null);
  chart.rows[1].values.push(0);
  chart.rows.push({ ...chart.rows[1], name: "excluded", values: [55, 70] });
  chart.selection = [1, 0];
  const body = { id: target.id, kind: "chart", document: JSON.stringify(chart) };
  const preview = thumbnailData({ ...target, kind: "chart" }, JSON.stringify({ id: target.id, version: 1, body }));
  assert.deepEqual(preview.rows.map(row => [row.name, row.value]), [["乙", 0], ["甲", null]]);
  assert.equal(preview.colors.id, "warm");
  assert.match(preview.label, /M2/);
});

test("thumbnail: only a joined library reads, explicitly regenerates, and checks the active head", async t => {
  t.after(() => bindLibrary());
  const calls: string[] = [];
  const signal = new AbortController().signal;
  let version = 1;
  const get: typeof fetch = async (url, init) => {
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), target.library);
    assert.equal(headers.get("X-WildBench-Sample"), "1");
    assert.equal(headers.get("X-WildBench-Thumbnail"), "1");
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    calls.push(String(url));
    return String(url).endsWith("/metadata") ? Response.json({ ...target, version }) : new Response(ranking("A", -5));
  };
  bindLibrary();
  await assert.rejects(readThumbnail(target, signal, get));
  assert.equal(calls.length, 0);
  bindLibrary(target.library);
  const first = await readThumbnail(target, signal, get);
  assert.deepEqual(await readThumbnail(target, signal, get), first);
  const path = "/api/v1/work-library/A";
  assert.deepEqual(calls, [path, path + "/metadata", path, path + "/metadata"]);
  version++;
  await assert.rejects(readThumbnail(target, signal, get));
});

test("thumbnail: late responses after switching library, recycling or closing are discarded", async t => {
  t.after(() => bindLibrary());
  for (const action of ["switch", "trash", "abort"]) {
    bindLibrary(target.library);
    const controller = new AbortController();
    let reads = 0;
    await assert.rejects(readThumbnail(target, controller.signal, async () => {
      if (++reads === 1) return new Response(ranking("A", -5));
      if (action === "switch") bindLibrary("other");
      if (action === "abort") controller.abort();
      return action === "trash" ? new Response(null, { status: 404 }) : Response.json(target);
    }));
    assert.equal(reads, 2);
  }
});
