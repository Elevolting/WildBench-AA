import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { isFigureDraft, joinedCharts } from "../src/app/builder/chart-library/joined-charts";
import type { LibraryCard } from "../src/app/builder/chart-library/chart-library-session";
import { readEdits, stageFigure, stageTitle, manualClear } from "../src/app/builder/chart-library/theme-recovery";
import { styleKey, validStyleKey, withFigure } from "../src/app/builder/chart-library/figure-field";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { figurePresets, readFigureStyle } from "../src/shared/figure-style";
import type { Item } from "../src/shared/work-items";

const library = "lab-A";
const a = "custom-chart-A";
const b = "custom-chart-B";
const source = { id: a, library, version: 4, kind: "column" };
const custom = readFigureStyle({
  ...figurePresets[2].style, background: "#feedce", series: [{ id: "A", lineStyle: "dotted", pointShape: "diamond" }],
});
const initial = readChartDocument(JSON.stringify({
  kind: "column", title: "同名图", source: "合成来源", description: "试验数据", referenceUrl: "#",
  measures: ["得分", "开销"].map((label, i) => ({ label, format: "number", better: i ? "lower" : "higher", scale: "linear", reversed: false })),
  rows: [[0, null], [62.125, 0]].map((values, i) => ({ name: "模拟 " + i, provider: "模拟", group: "G", values })),
}));

// A transport double for the client state machine, not an end-to-end browser test.
function fixture(t: TestContext) {
  const storage = new Map<string, string>();
  const previous = globalThis.fetch;
  for (const [name, value] of Object.entries({
    window: new EventTarget(),
    localStorage: {
      get length() { return storage.size; },
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, raw: string) => { storage.set(key, raw); },
      removeItem: (key: string) => { storage.delete(key); },
      key: (index: number) => [...storage.keys()][index],
    },
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  bindLibrary(library);
  t.after(() => { globalThis.fetch = previous; bindLibrary(); });
  function chart(id: string, version: number): Item {
    return { id, version, body: { id, kind: "chart", document: serializeChartDocument(initial) } };
  }
  const head = chart(a, 4), other = chart(b, 7);
  const puts: string[] = [];
  const receipts = new Map<string, number>();
  const fault = { before: false, after: false, unreadable: false, removed: false };
  globalThis.fetch = async (url, init) => {
    const path = String(url);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (path.endsWith("/work-items")) return Response.json({ items: [other, head].map(item =>
      ({ id: item.id, kind: "chart", version: item.version, title: "同名图", trashed: false })) });
    if (path.endsWith("/" + b)) {
      assert.notEqual(init?.method, "PUT");
      return Response.json(other);
    }
    if (path.endsWith("/" + a + "/receipt")) {
      if (fault.unreadable) return new Response(null, { status: 503 });
      if (fault.removed && puts.length) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
      return Response.json({ version: head.version, acceptedVersion: receipts.get(headers.get("X-WildBench-Operation")!) ?? null });
    }
    assert.ok(path.endsWith("/" + a));
    if (init?.method !== "PUT") return Response.json(head);
    const { operationId, baseVersion, body } = JSON.parse(String(init.body));
    puts.push(operationId);
    if (fault.before) throw new TypeError("not sent");
    if (!receipts.has(operationId)) {
      assert.equal(baseVersion, head.version);
      head.body = body;
      receipts.set(operationId, ++head.version);
    }
    if (fault.after) throw new TypeError("lost");
    return Response.json({ snapshot: head });
  };
  async function open(id = a) {
    const shown: LibraryCard[] = [];
    const state = joinedCharts(card => shown.push(card), () => {});
    state.refresh(id);
    await Promise.all(state.pending());
    assert.equal(state.read().status, "saved");
    return { state, current: () => shown.at(-1)! };
  }
  return { storage, head, puts, fault, receipts, open };
}

test("figure field: canonical default, exact operation, storage limits and stale clears", t => {
  const { storage } = fixture(t);
  assert.equal(styleKey(), "null");
  assert.equal(validStyleKey("null "), false);
  assert.equal(validStyleKey(JSON.stringify({ ...custom, foreign: "X" })), false);
  const edit = stageFigure(source, undefined, custom);
  assert.doesNotMatch(edit.raw!, /合成来源|试验数据|模拟|rows|measures|publication/);
  assert.deepEqual(withFigure(withFigure(initial, edit.entry.target), edit.entry.original), initial);
  assert.equal(readEdits({ ...source, library: "lab-B" }).files.length, 0);
  assert.equal(readEdits({ ...source, id: b }).files.length, 0);
  assert.equal(readEdits({ ...source, kind: "scatter" }).files.length, 0);
  assert.equal(readEdits({ ...source, version: 3 }).files.length, 0);
  assert.throws(() => stageTitle(source, "A", "B", edit));
  const old = readEdits(source).files[0];
  const extra = stageFigure(source, custom, undefined);
  manualClear(old);
  assert.throws(() => manualClear(edit));
  assert.deepEqual(readEdits(source).files.map(f => f.raw), [extra.raw]);
  const name = [...storage.keys()][0];
  storage.set(name, extra.raw! + " ");
  assert.throws(() => manualClear(extra));
  assert.equal(readEdits(source).files.length, 0);
  assert.ok(readEdits(source).issue);
  assert.equal(storage.size, 1);
});

for (const mode of ["before", "after", "unreadable", "peer-data", "peer-style", "peer-same"] as const) {
  test("joined chart style: exact retry and cold recovery, " + mode, async t => {
    const { open, head, storage, puts, receipts, fault } = fixture(t);
    const first = await open();
    fault.after = mode === "after" || mode === "unreadable";
    fault.before = !fault.after;
    fault.unreadable = mode === "unreadable";
    assert.equal(first.state.setFigure(first.current(), custom), true);
    assert.equal(isFigureDraft(first.state.read()), true);
    await Promise.all(first.state.pending());
    assert.equal(puts.length, 2);
    assert.deepEqual(first.current().appearance.figureStyle, custom);
    assert.equal(head.version, fault.after ? 5 : 4);
    if (mode === "after") {
      assert.equal(storage.size, 0);
      assert.equal(first.state.read().status, "saved");
      assert.equal(first.state.read().dirty, false);
      return;
    }
    if (mode === "unreadable") {
      assert.equal(first.state.read().status, "failed");
      assert.match(first.state.read().error, /无法核对图表操作/);
    }
    assert.equal(storage.size, 1);
    assert.equal(isFigureDraft(first.state.read()), true);
    const op = first.state.read().review!.entry.operation.operationId;
    assert.equal((await open(b)).state.read().edits?.files.length, 0);
    if (mode.startsWith("peer")) {
      head.body.document = serializeChartDocument(mode === "peer-data"
        ? { ...initial, spec: { ...initial.spec, title: "对方新标题" } }
        : withFigure(initial, styleKey(mode === "peer-same" ? custom : figurePresets[1].style)));
      head.version++;
    }
    Object.assign(fault, { before: false, after: false, unreadable: false });
    const { state, current } = await open();
    const file = state.read().edits!.files[0];
    assert.equal(file.entry.field, "figure");
    assert.equal(file.entry.operation.operationId, op);
    assert.equal(state.read().dirty, false);
    assert.equal(isFigureDraft(state.read()), false);
    state.reviewEdit(file);
    assert.equal(isFigureDraft(state.read()), true);
    assert.deepEqual(current().appearance.figureStyle, custom);
    assert.equal(puts.length, 2);
    state.retryEdit(file);
    await Promise.all(state.pending());
    if (mode === "peer-style" || mode === "peer-same") {
      assert.equal(state.read().status, "conflict");
      assert.equal(storage.size, 1);
      assert.equal(head.version, 5);
      assert.equal(puts.length, 2);
      return;
    }
    assert.equal(puts.length, mode === "unreadable" ? 2 : 3);
    assert.deepEqual([...new Set(puts)], [op]);
    assert.equal(head.version, mode === "peer-data" ? 6 : 5);
    assert.equal(receipts.size, 1);
    assert.equal(storage.size, 0);
    assert.equal(state.read().status, "saved");
    assert.equal(isFigureDraft(state.read()), false);
    const read = readChartDocument(head.body.document);
    assert.equal(read.spec.title, mode === "peer-data" ? "对方新标题" : initial.spec.title);
    assert.deepEqual(read.appearance.figureStyle, custom);
    assert.deepEqual({ ...read.spec, title: initial.spec.title }, initial.spec);
  });
}

test("chart receipt explicitly reporting removal remains a conflict", async t => {
  const { open, head, storage, puts, fault } = fixture(t);
  const { state, current } = await open();
  fault.removed = true;
  assert.equal(state.setFigure(current(), custom), true);
  await Promise.all(state.pending());
  assert.equal(state.read().status, "conflict");
  assert.match(state.read().error, /原图已不在活动工作库/);
  assert.equal(state.read().undo, undefined);
  assert.equal(head.version, 5);
  assert.equal(puts.length, 1);
  assert.equal(storage.size, 1);
});

test("an explicitly abandoned chart style cannot claim a peer's identical style on refresh", async t => {
  const { open, head, fault, puts } = fixture(t);
  const first = await open();
  fault.before = true;
  first.state.setFigure(first.current(), custom);
  await Promise.all(first.state.pending());
  fault.before = false;
  assert.equal(first.state.discardEdit(first.state.read().review!), true);
  await Promise.all(first.state.pending());
  const peer = await open();
  peer.state.setFigure(peer.current(), custom);
  await Promise.all(peer.state.pending());
  assert.deepEqual(peer.state.read().confirmedUndo, {
    workKey: a, libraryId: library, operationId: puts.at(-1), version: 5, before: undefined, after: custom,
  });
  first.state.refresh(a);
  await Promise.all(first.state.pending());
  assert.deepEqual(first.current().appearance.figureStyle, custom);
  assert.equal(first.state.read().confirmedUndo, undefined);
  assert.equal(first.state.read().undo, undefined);
  assert.equal(head.version, 5);
});

for (const toolbar of [false, true]) {
  for (const scenario of ["own", "aba", "lost", "missing-receipt"] as const) {
    test(`chart style rollback ${toolbar ? "toolbar" : "dialog"} requires exact owner: ${scenario}`, async t => {
      const { open, head, fault, puts, receipts } = fixture(t);
      const { state, current } = await open();
      state.setFigure(current(), custom);
      await Promise.all(state.pending());
      assert.equal(head.version, 5);
      const op = puts[0];
      assert.equal(receipts.get(op), 5);
      if (scenario === "aba") {
        const peer = await open();
        for (const next of [figurePresets[1].style, custom]) {
          peer.state.setFigure(peer.current(), next);
          await Promise.all(peer.state.pending());
        }
      } else if (scenario === "missing-receipt") receipts.clear();
      else if (scenario === "lost") fault.after = true;
      const before = puts.length;
      if (toolbar) state.undo();
      else state.setFigure(current(), undefined);
      await Promise.all(state.pending());
      if (scenario === "aba" || scenario === "missing-receipt") {
        assert.equal(state.read().status, "conflict");
        assert.equal(state.read().review?.entry.operation.undoOf, op);
        assert.equal(puts.length, before);
        const cold = await open();
        const file = cold.state.read().edits!.files[0];
        assert.equal(file.entry.operation.undoOf, op);
        cold.state.reviewEdit(file);
        cold.state.retryEdit(file);
        await Promise.all(cold.state.pending());
        assert.equal(cold.state.read().status, "conflict");
        assert.equal(puts.length, before);
        assert.equal(head.version, scenario === "aba" ? 7 : 5);
        assert.deepEqual(readChartDocument(head.body.document).appearance.figureStyle, custom);
        assert.equal(cold.state.discardEdit(file), true);
        await Promise.all(cold.state.pending());
        assert.equal(cold.state.read().confirmedUndo, undefined);
        return;
      }
      assert.equal(state.read().status, "saved");
      assert.equal(state.read().confirmedUndo, undefined);
      assert.equal(state.read().undo, undefined);
      assert.equal(head.version, 6);
      assert.equal(receipts.size, 2);
      assert.equal(puts.length - before, scenario === "lost" ? 2 : 1);
      assert.deepEqual(readChartDocument(head.body.document), initial);
    });
  }
}

for (const scenario of ["normal", "live retry", "cold retry", "aba"] as const) {
  test(`chart: explicit reset is its own confirmed edit, not implicit undo (${scenario})`, async t => {
    const { open, head, puts, receipts, fault } = fixture(t);
    const { state, current } = await open();
    state.setFigure(current(), custom);
    await Promise.all(state.pending());
    const original = puts[0];
    if (scenario === "aba") {
      const peer = await open();
      for (const next of [figurePresets[1].style, custom]) {
        peer.state.setFigure(peer.current(), next);
        await Promise.all(peer.state.pending());
      }
    }
    fault.before = scenario.endsWith("retry");
    const count = puts.length;
    assert.ok(state.setFigure(current(), undefined, { reset: true }));
    await Promise.all(state.pending());
    if (scenario === "aba") {
      assert.equal(puts.length, count);
      assert.equal(state.read().status, "conflict");
      assert.equal(state.read().review?.entry.operation.undoOf, original);
      assert.deepEqual(readChartDocument(head.body.document).appearance.figureStyle, custom);
      return;
    }
    if (fault.before) {
      assert.equal(head.version, 5);
      fault.before = false;
      if (scenario === "cold retry") {
        const cold = await open();
        const file = cold.state.read().edits!.files[0];
        assert.equal(file.entry.operation.undoOf, original);
        cold.state.reviewEdit(file);
        cold.state.retryEdit(file);
        await Promise.all(cold.state.pending());
        assert.equal(cold.state.read().confirmedUndo, undefined);
        assert.equal(head.version, 6);
        assert.equal(receipts.size, 2);
        return;
      }
      state.retryEdit(state.read().review!);
      await Promise.all(state.pending());
    }
    const reset = state.read().confirmedUndo;
    assert.ok(reset);
    assert.equal(reset.operationId, puts.at(-1));
    assert.notEqual(reset.operationId, original);
    assert.equal(reset.version, 6);
    assert.deepEqual(reset.before, custom);
    assert.equal(reset.after, undefined);
    assert.equal(receipts.size, 2);
    assert.deepEqual(readChartDocument(head.body.document), initial);
    assert.ok(state.setFigure(current(), custom, { undoOf: reset.operationId }));
    await Promise.all(state.pending());
    assert.equal(receipts.size, 3);
    assert.equal(head.version, 7);
    assert.equal(state.read().confirmedUndo, undefined);
    assert.deepEqual(readChartDocument(head.body.document).appearance.figureStyle, custom);
  });
}

test("chart: explicit reset and undo never authorize a different action or target", async t => {
  const { open, puts, receipts } = fixture(t);
  const { state, current } = await open();
  state.setFigure(current(), custom);
  await Promise.all(state.pending());
  const undoOf = puts[0];
  assert.equal(state.setFigure(current(), undefined, { undoOf: "stale" }), false);
  assert.equal(state.setFigure(current(), undefined, { undoOf, reset: true }), false);
  assert.equal(state.setFigure(current(), custom, { reset: true }), false);
  assert.equal(state.setFigure(current(), figurePresets[2].style, { undoOf }), false);
  assert.equal(puts.length, 1);
  assert.equal(receipts.size, 1);
});
