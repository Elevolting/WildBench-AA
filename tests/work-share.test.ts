import assert from "node:assert/strict";
import test from "node:test";
import { rankingShareLink, snapshotKeys } from "../src/app/builder/_leaderboards/ranking-snapshot";
import { readRankingPair } from "../src/app/builder/_leaderboards/ranking-pair";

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
