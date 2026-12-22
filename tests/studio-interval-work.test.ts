import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { JoinedMatrices } from "../src/app/builder/studio/_matrix/joined-matrices";
import { prepareStudioIntervalMatrix, readStudioIntervalMatrix } from "../src/app/builder/studio/_matrix/studio-interval-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { apiPrefix } from "../src/shared/import-api";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { projectMatrixToGallery } from "../src/shared/charts/matrix-chart-projection";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { prepareMatrixWrite, readMatrixFile, serializeMatrixDraft, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode, writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";

const build = { version: "test", buildId: "studio-interval-v3" };
const work = "work-interval-studio-roundtrip";

function createDraftFixture() {
  const spec = readChartSpec(JSON.stringify({
    kind: "interval", title: "合成区间原值", description: "作者原稿", source: "合成", referenceUrl: "#",
    measure: { label: "甲".repeat(60), unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    rows: [
      { name: "同名", provider: "同厂", low: -2, value: 0, high: 2, samples: 0, rankRange: "并列 2–4" },
      { name: "同名", provider: "同厂", low: 1, value: 2, high: 8, samples: null, rankRange: "第5-7（开放）" },
    ],
  }));
  if (spec.kind !== "interval") throw new Error("fixture");
  const { payload } = planEditableIntervalMatrixCopy(spec, undefined, (dimension, index) => dimension + "-studio-" + index);
  return { plain: payload.draft, raw: writeIntervalMatrixWorkDocument(payload) };
}

function roster(draft: MatrixDraft) {
  const transfer = draft.intervalTransfer!;
  const roles = ["low", "value", "high", "samples"] as const;
  const rank = new Map(transfer.rankRanges.map(r => [r.rowId, r.text]));
  return draft.spec.rows.map((row, i) => {
    const id = draft.rowIds![i];
    return [id, row.sourceObservation, rank.get(id), ...roles.map(role => row.values[draft.columnIds!.indexOf(transfer.columnIds[role])])];
  });
}

test("a protected Studio draft cannot silently serialize through ordinary Matrix v1", () => {
  const { raw, plain } = createDraftFixture();
  const draft = readStudioIntervalMatrix(raw);
  assert.deepEqual(roster(draft), [["row-studio-0", 1, "并列 2–4", -2, 0, 2, 0], ["row-studio-1", 2, "第5-7（开放）", 1, 2, 8, null]]);
  assert.equal(prepareStudioIntervalMatrix(draft).raw, raw);
  assert.throws(() => serializeMatrixFile(draft), /专用 v3/);
  assert.throws(() => serializeMatrixDraft(draft), /专用 v3/);
  assert.throws(() => prepareMatrixWrite(draft), /专用 v3/);
  assert.throws(() => readMatrixFile(raw), /不支持区间矩阵/);
  assert.throws(() => projectMatrixToGallery(draft, { kind: "column", rows: [draft.rowIds![0]], columns: [draft.columnIds![0]] }), /不能无损保留原名次区间/);
  assert.equal(serializeMatrixDraft(plain), JSON.stringify({ version: 1, ...plain }));
});

test("ordinary joined Studio private v3 create, one edited value, undo/redo and cold joined reopen keep original rank and nil", async t => {
  const dir = mkdtempSync(join(tmpdir(), "wildbench-studio-interval-"));
  let store = new WorkStore(dir);
  let api = createApi(build, store);
  const originalFetch = globalThis.fetch;
  const storage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const bookmarks = new Map<string, string>();
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: (key: string) => bookmarks.get(key) ?? null,
    setItem: (key: string, value: string) => bookmarks.set(key, value),
  }});
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (storage) Object.defineProperty(globalThis, "sessionStorage", storage);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
    bindLibrary();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const library = libraryIdentity(store).id;
  bindLibrary(library);
  let puts = 0, lose = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname = url.pathname.slice(apiPrefix.length);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (url.pathname.endsWith("/" + work) || url.pathname.endsWith("/" + work + "/receipt")) {
      assert.equal(headers.get(intervalMatrixWorkHeader), intervalMatrixWorkMode);
    }
    const response = await api.request(url.href, init);
    if (init?.method === "PUT") {
      puts++;
      if (lose) {
        lose = false;
        assert.equal(response.status, 200);
        throw new Error("synthetic loss of committed write acknowledgement");
      }
    }
    return response;
  };

  const { raw, plain } = createDraftFixture();
  const studio = await JoinedMatrices.open(library);
  await studio.create(work, readStudioIntervalMatrix(raw));
  assert.equal(studio.version, 1);
  assert.equal(studio.saved.raw, raw);
  const base = studio.saved.draft;
  const desired = { ...base, spec: { ...base.spec, rows: base.spec.rows.map((row, i) => ({
    ...row, values: row.values.map((n, c) => i === 1 && base.columnIds![c] === base.intervalTransfer!.columnIds.value ? 3 : n),
  })) } };
  await assert.rejects(() => studio.save(work, base, studio.prepare(plain)), /不并入旧编辑或替换整表/);
  assert.equal(puts, 1);
  lose = true;
  await studio.save(work, base, studio.prepare(desired));
  assert.equal(puts, 2);
  assert.equal(studio.version, 2);
  assert.equal(studio.canUndo, true);
  const expectedEdit = [["row-studio-0", 1, "并列 2–4", -2, 0, 2, 0], ["row-studio-1", 2, "第5-7（开放）", 1, 3, 8, null]];
  assert.deepEqual(roster(studio.saved.draft), expectedEdit);
  await studio.undo();
  assert.equal(studio.version, 3);
  assert.equal(studio.saved.raw, raw);
  assert.equal(studio.canRedo, true);
  await studio.redo();
  assert.equal(studio.version, 4);
  assert.deepEqual(roster(studio.saved.draft), expectedEdit);
  assert.equal(puts, 4);
  assert.equal(store.history(work).length, 4);

  store.close();
  store = new WorkStore(dir, { create: false });
  api = createApi(build, store);
  bookmarks.clear();
  const rejoined = await JoinedMatrices.open(library, work);
  assert.equal(rejoined.version, 4);
  assert.deepEqual(roster(rejoined.saved.draft), expectedEdit);
  assert.equal(rejoined.saved.draft.intervalTransfer?.sourceMeasure.label.length, 60);
  assert.equal(puts, 4);
});
