import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { LeaderboardStorage } from "../src/app/builder/leaderboard-storage";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { editRankingRow, editStudioRanking } from "../src/app/builder/studio/_ranking/studio-ranking-session";
import { discardPendingRecovery, keepRecovery, openRecovery, pendingEdits, readRecoveryExcerpt,
  type Recovery } from "../src/app/builder/studio/_ranking/studio-small-recovery";

function setup(t: TestContext) {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const entries = new Map<string, string>();
  const local = {
    get length() { return entries.size; },
    key: (i: number) => [...entries.keys()][i],
    getItem: (name: string) => entries.get(name) ?? null,
    setItem: (name: string, raw: string) => entries.set(name, raw),
    removeItem: (name: string) => { entries.delete(name); },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: local });
  t.after(() => {
    bindLibrary();
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const library = "library-12", id = "board-a", row = "model-6";
  bindLibrary(library);
  const body = { id, updatedAt: "2026-12-11T04:15:23.777Z", customColors: {},
    dataset: { title: "Same title", metric: "Old accuracy", source: "Lab", sourceUrl: "https://example.invalid/private",
      models: [{ rowId: row, name: "Unchanged", provider: "Other", score: 0, cost: null, publicApi: null }] } };
  const head = { id, version: 1, body };
  const storage = { identity: { id: library }, snapshot: () => head } as unknown as LeaderboardStorage;
  const draft = (score: number) => editStudioRanking(body, new Map(),
    { models: editRankingRow(body.dataset, row, { score }) });
  const saved = (score: number) => keepRecovery(storage, draft(score))!;
  const name = (item: Recovery) => "wildbench.studio-edit.v1." + library + "." + id + "." + item.operation.operationId;
  const refuse = (item: Recovery) => {
    const before = [...entries];
    assert.throws(() => readRecoveryExcerpt(storage, id, item), /无法核实/);
    assert.throws(() => discardPendingRecovery(storage, id, item), /无法核实/);
    assert.deepEqual([...entries], before);
  };
  return { library, id, row, head, body, storage, draft, saved, name, refuse, entries, local };
}

test("blocked restore permits a local-only delta, not a relabelled work or sibling draft", t => {
  const { storage, head, id, row, entries, name, saved } = setup(t);
  const first = saved(43.375), second = saved(98.25);
  const before = [...entries];
  head.version = 2;
  head.body.dataset.metric = "Duration";
  const item = pendingEdits(storage, id).found[0];
  assert.throws(() => openRecovery(storage, id, item), /指标/);
  const file = readRecoveryExcerpt(storage, id, item);
  assert.equal(file.format, "wildbench.studio-edit-excerpt");
  assert.match(file.notice, /不是可导入/);
  assert.equal(file.workId, id);
  assert.equal(file.baseVersion, 1);
  assert.equal(file.updatedAt, first.operation.updatedAt);
  assert.equal(file.hasPreviousAttempt, false);
  const text = JSON.stringify(file);
  assert.doesNotMatch(text, /Duration|Old accuracy|Same title|Lab|Unchanged|private|library-12|98\.25|operationId/);
  assert.deepEqual(JSON.parse(text).changes, [
    { row, field: "score", before: 0, after: 43.375 },
    { row, field: "originalMeasurement", after: { score: 0, cost: null } },
  ]);
  assert.deepEqual([...entries], before);
  assert.equal(head.body.dataset.models[0].score, 0);
  discardPendingRecovery(storage, id, item);
  assert.deepEqual([...entries], [[name(second), second.raw]]);
  assert.throws(() => discardPendingRecovery(storage, id, item));
  head.body.dataset.metric = "Old accuracy";
  assert.equal(openRecovery(storage, id, second).dataset.models[0].score, 98.25);
});

test("true 0, missing cost and an unconfirmed intermediate value stay distinct", t => {
  const { storage, body, id, row, draft } = setup(t);
  const cost = keepRecovery(storage, editStudioRanking(body, new Map(),
    { models: editRankingRow(body.dataset, row, { cost: 0 }) }))!;
  assert.deepEqual(readRecoveryExcerpt(storage, id, cost).changes[0],
    { row, field: "cost", before: null, after: 0 });
  const first = draft(43.375);
  first.recovery = keepRecovery(storage, first);
  const back = keepRecovery(storage, draft(0), first.recovery, first)!;
  const file = readRecoveryExcerpt(storage, id, back);
  assert.equal(file.hasPreviousAttempt, true);
  assert.deepEqual(file.changes[0], { row, field: "score", before: 0, after: 0, attempted: { value: 43.375 } });
});

test("a stale selection cannot inspect or remove another work, library, command or replaced bytes", t => {
  const { head, id, library, entries, saved, refuse, name } = setup(t);
  const first = saved(9), second = saved(11);
  bindLibrary();
  refuse(first);
  bindLibrary("library-13");
  refuse(first);
  bindLibrary(library);
  head.id = "board-b";
  refuse(first);
  head.id = id;
  head.body.id = "board-b";
  refuse(first);
  head.body.id = id;
  refuse({ ...first, operation: { ...first.operation, baseVersion: 2 } });
  refuse({ ...first, raw: second.raw });
  entries.set(name(first), second.raw!);
  refuse(first);
  refuse({ ...first, raw: second.raw });
});

test("malformed or out-of-scope deltas are refused even with a recomputed checksum", t => {
  const { saved, entries, refuse, name } = setup(t);
  const item = saved(18);
  const original = JSON.parse(item.raw!)[1];
  for (const edit of [
    (s: string) => s.replace('"field":"score"', '"field":"artwork"'),
    (s: string) => s.replace('"after":18', '"after":"18"'),
    (s: string) => s.replace('"score":0', '"score":0,"extra":"other"'),
    (s: string) => s.replace('"field":"score"', '"field":"score","notes":"secret"'),
    (s: string) => s.replace('"model-6"', '"row /home/user/data"'),
    (s: string) => s.replace('"before":0', '"before":0,"before":1'),
    (s: string) => s.replace('"after":18', '"after":18,"attempted":{"value":3}'),
  ]) {
    const text = edit(original);
    assert.notEqual(text, original);
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    const raw = JSON.stringify([(hash >>> 0).toString(16), text]);
    entries.set(name(item), raw);
    refuse({ ...item, raw });
  }
});

test("remove failure, no-op and a late replacement never report successful discard", t => {
  const { saved, name, local, entries, storage, id } = setup(t);
  const item = saved(8), other = saved(7);
  const discard = () => discardPendingRecovery(storage, id, item);
  const remove = local.removeItem;
  local.removeItem = () => { throw new Error("denied"); };
  assert.throws(discard, /无法确认/);
  local.removeItem = () => {};
  assert.throws(discard, /无法确认/);
  local.removeItem = remove;
  let reads = 0;
  local.getItem = key => {
    if (++reads === 2) entries.set(key, other.raw!);
    return entries.get(key) ?? null;
  };
  assert.throws(discard, /无法确认/);
  assert.equal(entries.get(name(item)), other.raw);
  assert.equal(entries.get(name(other)), other.raw);
});
