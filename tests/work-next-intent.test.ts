import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import example from "../src/shared/catalog/example.json";
import { defaultLeaderboardStore } from "../src/app/builder/leaderboard-store";
import type { LeaderboardStorage } from "../src/app/builder/leaderboard-storage";
import { applyStudioDraft, editRankingRow, editStudioRanking, type StudioRankingDraft } from "../src/app/builder/studio/_ranking/studio-ranking-session";
import { keepRecovery, openRecovery, pendingEdits, resolveSecondEdit } from "../src/app/builder/studio/_ranking/studio-small-recovery";

function setup(t: TestContext, numeric: boolean) {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const map = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i],
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
  } });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const original = defaultLeaderboardStore(example, "2026-12-12T05:00:00.000Z").boards[0];
  const body = { ...original, dataset: { ...original.dataset, models: original.dataset.models.map(row => {
    const copy = { ...row };
    delete copy.originalMeasurement;
    return copy;
  }) } };
  const { id, dataset } = body;
  let head = { id, version: 1, body };
  const storage = { identity: { id: "library-a" }, snapshot: () => head } as unknown as LeaderboardStorage;
  const set = (source: typeof dataset, score: number, title: string) => numeric ?
    { models: editRankingRow(source, source.models[0].rowId!, { score }) } : { title };
  const first = editStudioRanking(body, new Map(), set(dataset, 71.875, "B"));
  first.recovery = keepRecovery(storage, first)!;
  const failed = new Map([[id, { status: "failed" as const, draft: first, message: "offline" }]]);
  const back = editStudioRanking(body, failed, set(first.dataset, dataset.models[0].score, dataset.title));
  back.recovery = keepRecovery(storage, back, first.recovery, first)!;
  assert.equal(map.size, 1);
  assert.ok(back.recovery.raw && !back.recovery.raw.includes('"models"') && !back.recovery.raw.includes("artwork"));
  const pending = pendingEdits(storage, id);
  assert.equal(pending.found.length, 1);
  assert.equal(pending.found[0].operation.previous?.operationId, first.recovery.operation.operationId);
  assert.notEqual(pending.found[0].operation.operationId, first.recovery.operation.operationId);
  const read = () => openRecovery(storage, id, pending.found[0]);
  const apply = (draft: StudioRankingDraft, accepted?: boolean) => {
    const resolved = resolveSecondEdit(draft, head.body.dataset, accepted);
    return applyStudioDraft({ activeId: id, boards: [head.body] }, resolved, draft.recovery!.operation.updatedAt);
  };
  const load = (next: typeof dataset) => { head = { ...head, version: head.version + 1, body: { ...body, dataset: next } }; };
  return { dataset, first, back, read, apply, load, set };
}

for (const numeric of [false, true]) {
  test("a second intent back to the original survives restart, without phantom writes: " + (numeric ? "score" : "title"), t => {
    const { dataset, first, back, read, apply, load, set } = setup(t, numeric);
    for (const draft of [back, read()]) {
      assert.throws(() => apply(draft), /核对/);
      const absent = apply(draft, false);
      assert.equal(absent.edits.length, 0);
      assert.deepEqual(absent.state.boards[0].dataset, dataset);
    }
    load(first.dataset);
    for (const draft of [back, read()]) {
      assert.throws(() => apply(draft, false), /修改/); // same B, another writer
      const committed = apply(draft, true);
      assert.equal(committed.edits.length, 1);
      const actual = committed.state.boards[0].dataset;
      assert.equal(actual.title, dataset.title);
      assert.equal(actual.models[0].score, dataset.models[0].score);
      if (numeric) assert.deepEqual(actual.models[0].originalMeasurement, first.dataset.models[0].originalMeasurement);
    }
    load({ ...first.dataset, ...set(first.dataset, 95.125, "C") });
    assert.throws(() => apply(read(), true), /修改/);
    assert.throws(() => apply(read(), false), /修改/);
    // The prior B is confirmed but this user explicitly wants B again. Do not publish
    // an intervening C just because the command is a no-op relative to B.
    assert.throws(() => apply({ ...back, dataset: first.dataset }, true), /修改/);
  });
}
