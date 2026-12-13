import assert from "node:assert/strict";
import test from "node:test";
import { rankingShareLink, snapshotKeys } from "../src/app/builder/_leaderboards/ranking-snapshot";
import { chooseRankingSide, rankingPairQuery, readRankingPair } from "../src/app/builder/_leaderboards/ranking-pair";

test("share selects stable provider / endpoint / tier identities and rejects missing or ambiguous rows", () => {
  const models = ["North", "South", "West"].map(provider =>
    ({ name: "Twin", provider, score: 1, cost: null, publicApi: null }));
  const link = () => rankingShareLink("http://localhost:3000/builder", "default", { left: "a", right: "b" }, ["a", "b", "c"], models);
  const query = new URL(link()).searchParams;
  const read = () => readRankingPair(snapshotKeys(models), "snapshot-default", query);
  models.reverse();
  assert.equal(read().leftIndex, 2);
  assert.equal(read().rightIndex, 1);
  models.pop();
  assert.equal(read().canCompare, false);
  models.push(models[0]);
  assert.throws(link, /唯一/);
  assert.equal(readRankingPair(snapshotKeys(models), "snapshot-default",
    new URLSearchParams("snapshot-default-left=snapshot-0&snapshot-default-right=snapshot-1")).canCompare, false);
});

test("reopened snapshot: max/low survive reordering; missing tier never silently selects the top two", () => {
  const sample = ["max", "middle", "low"].map((serviceTier, i) => ({
    name: "Twin", provider: "Lab", endpoint: "public", serviceTier, score: 80 - i, cost: i, publicApi: true,
  }));
  const link = rankingShareLink("http://localhost:3000/builder?tab=compare&private=omit", "first",
    { left: "m", right: "l" }, ["m", "d", "l"], sample);
  const query = new URL(link).searchParams;
  assert.equal(query.has("private"), false);
  query.set("snapshot", "second");
  const read = (rows: typeof sample) => readRankingPair(snapshotKeys(rows), "snapshot-second", query);
  const reversed = read([...sample].reverse());
  assert.deepEqual([reversed.leftIndex, reversed.rightIndex, reversed.canCompare], [2, 0, true]);
  for (const replacement of [
    [], [{ ...sample[2], provider: "Elsewhere" }], [{ ...sample[2], endpoint: "other" }],
    [{ ...sample[2], serviceTier: "base" }], [sample[2], sample[2]],
  ]) {
    const result = read([...sample.slice(0, 2), ...replacement]);
    assert.equal(result.hasPicks, true);
    assert.equal(result.canCompare, false);
    assert.equal(result.rightIndex, -1);
  }
});

test("snapshot requests fail closed on mixed, legacy and duplicate pairs; explicit edits clear stale namespaces", () => {
  const keys = ["model:max", "model:low", "model:other"];
  const prefix = "snapshot-new";
  const query = new URLSearchParams("snapshot=new&snapshot-old-left=model:max&snapshot-old-right=model:low");
  const read = () => readRankingPair(keys, prefix, query);
  const apply = (pair: { left: string; right: string }) => {
    for (const [k, v] of Object.entries(rankingPairQuery(prefix, query, pair))) {
      if (v) query.set(k, v);
      else query.delete(k);
    }
  };
  const blocked = () => assert.deepEqual([read().hasPicks, read().canCompare], [true, false]);
  assert.equal(read().canCompare, true);
  query.append("snapshot-old-left", "model:max");
  blocked();
  query.set("snapshot-old-left", "snapshot-0");
  blocked();
  query.set("snapshot-old-left", "");
  blocked();
  query.set("snapshot-old-left", keys[0]);
  query.set("snapshot-other-right", keys[2]);
  blocked();
  query.set("snapshot-new-left", keys[0]);
  blocked();
  query.set("snapshot-new-right", keys[1]);
  assert.equal(read().canCompare, true);
  query.append("snapshot", "old");
  blocked();
  apply(chooseRankingSide(read(), "left", keys[0]));
  blocked();
  assert.deepEqual(query.getAll("snapshot"), ["new"]);
  assert.equal(query.has("snapshot-other-right") || query.has("snapshot-old-left"), false);
  apply(chooseRankingSide(read(), "right", keys[1]));
  assert.equal(read().canCompare, true);
  apply({ left: "", right: "" });
  assert.equal(query.toString(), "snapshot=new");
  assert.equal(read().hasPicks, false);
  const local = readRankingPair(["a", "b"], "work", new URLSearchParams("snapshot-old-left=model:max&work-right=a&work-left=b"));
  assert.deepEqual([local.leftIndex, local.rightIndex], [1, 0]);
});
