import { test } from "node:test";
import assert from "node:assert/strict";
import example from "../src/shared/catalog/example.json";
import { defaultLeaderboardStore } from "../src/app/builder/leaderboard-store";
import type { LeaderboardStorage } from "../src/app/builder/leaderboard-storage";
import { applyStudioDraft, editStudioRanking, editRankingRow, updateRankingSaves } from "../src/app/builder/studio/_ranking/studio-ranking-session";
import { forgetRecovery, keepRecovery, openRecovery, pendingEdits } from "../src/app/builder/studio/_ranking/studio-small-recovery";

test("joined Studio: isolated drafts persist deltas only, restore explicitly against the right head, fail closed", () => {
  const map = new Map<string, string>();
  let quota = false;
  const store = {
    get length() { return map.size; },
    key: (index: number) => [...map.keys()][index],
    getItem: (key: string) => map.get(key) ?? null,
    setItem(key: string, value: string) {
      if (quota) throw new Error("quota");
      map.set(key, value);
    },
    removeItem(key: string) { map.delete(key); },
  };
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });
  try {
    const initial = defaultLeaderboardStore(example, "2026-12-12T05:00:00.000Z");
    const body = initial.boards[0], { id, dataset } = body;
    let head = { id, body, version: 1 };
    const lib = (library: string) =>
      ({ identity: { id: library }, snapshot: () => head }) as unknown as LeaderboardStorage;
    const a = lib("library-one"), b = lib("library-two");
    const edit = editStudioRanking(body, new Map(), { title: "NEW" });
    assert.equal(keepRecovery({} as LeaderboardStorage, edit), undefined);
    const first = keepRecovery(a, edit)!;
    const second = keepRecovery(a, editStudioRanking(body, new Map(), { title: "TAB-2" }))!;
    assert.ok(first.raw && !first.raw.includes("artwork") && !first.raw.includes("models"));
    assert.equal(pendingEdits(a, id).found.length, 2);
    assert.equal(pendingEdits(b, id).found.length, 0);
    assert.equal(pendingEdits(a, "wrong-id").found.length, 0);
    assert.throws(() => openRecovery(b, id, first));
    const restored = openRecovery(a, id, first);
    const alternative = openRecovery(a, id, second);
    assert.equal(restored.dataset.title, "NEW");
    const review = updateRankingSaves(new Map(), { status: "restore", draft: restored, message: "review" });
    assert.equal(review.get(id)?.status, "failed");
    assert.equal(review.get(id)?.draft, restored);
    assert.equal(updateRankingSaves(review, { status: "restore", draft: alternative, message: "other" }), review);
    assert.equal(updateRankingSaves(review, { status: "clear", draft: alternative }), review);
    assert.equal(updateRankingSaves(new Map(), { status: "failed", draft: alternative, message: "late" }).size, 0);
    const retry = updateRankingSaves(review, { status: "saving", draft: restored });
    assert.equal(updateRankingSaves(retry, { status: "restore", draft: alternative, message: "busy" }), retry);
    assert.equal(updateRankingSaves(retry, { status: "clear", draft: restored }).size, 0);
    assert.equal(pendingEdits(a, id).found.length, 2);
    head = { id, version: 2, body: { ...body, dataset: { ...dataset, title: "REMOTE" } } };
    const conflict = openRecovery(a, id, first);
    assert.equal(conflict.dataset.title, "NEW");
    assert.throws(() => applyStudioDraft({ ...initial, boards: [head.body] }, conflict, first.operation.updatedAt), /修改/);
    forgetRecovery(first);
    assert.equal(pendingEdits(a, id).found[0].operation.operationId, second.operation.operationId);
    assert.throws(() => openRecovery(a, id, first));
    const [key, raw] = [...map.entries()][0];
    map.set(key, raw.replace("TAB-2", "TAB-3"));
    assert.equal(pendingEdits(a, id).found.length, 0);
    assert.match(pendingEdits(a, id).warning, /损坏/);
    forgetRecovery(second);
    assert.notEqual(map.get(key), undefined);
    quota = true;
    assert.match(keepRecovery(a, edit)!.issue ?? "", /下载/);
    assert.equal(map.size, 1);
    quota = false;
    head = { id, body, version: 1 };
    const heading = keepRecovery(a, editStudioRanking(body, new Map(), { metric: "OTHER" }))!;
    const unit = keepRecovery(a, editStudioRanking(body, new Map(), { costLabel: "USD/token" }))!;
    const updated = (patch: Partial<typeof dataset.models[number]>) => ({
      id, version: 2, body: { ...body, dataset: { ...dataset, models: dataset.models.map((r, i) => i ? r : { ...r, ...patch }) } },
    });
    head = updated({ score: 63.625 });
    assert.throws(() => openRecovery(a, id, heading), /数值/);
    assert.equal(openRecovery(a, id, unit).dataset.costLabel, "USD/token");
    head = updated({ cost: 0.0137 });
    assert.throws(() => openRecovery(a, id, unit), /数值/);
    head = { id, version: 2, body: { ...body, dataset: { ...dataset, models: [...dataset.models].reverse() } } };
    assert.equal(openRecovery(a, id, heading).dataset.metric, "OTHER");
    head = { id, body, version: 1 };
    const row = dataset.models[0];
    const numeric = editStudioRanking(body, new Map(), { models: editRankingRow(dataset, row.rowId!, { score: 0 }) });
    const data = keepRecovery(a, numeric)!;
    assert.ok(data.raw);
    assert.equal(openRecovery(a, id, data).dataset.models[0].score, 0);
    assert.deepEqual(JSON.parse(JSON.stringify(openRecovery(a, id, data).dataset)), JSON.parse(JSON.stringify(numeric.dataset)));
    head = { id, version: 2, body: { ...body, dataset: { ...dataset, metric: "OTHER" } } };
    assert.throws(() => openRecovery(a, id, data), /指标/);
  } finally {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
