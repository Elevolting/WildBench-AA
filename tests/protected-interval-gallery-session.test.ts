import assert from "node:assert/strict";
import { test } from "node:test";
import { workRoutes } from "../src/backend/work-library/routes";
import { WorkStore, type DatabaseSync } from "../src/backend/work-library/store";
import { migrationSchema } from "../src/backend/work-library/migration";
import { catalogSchema } from "../src/backend/work-library/catalog";
import { imageSchema } from "../src/backend/work-library/images";
import { metadataSchema } from "../src/backend/work-library/metadata";
import { galleryOpenIntent } from "../src/app/builder/chart-library/chart-open-link";
import { joinedCharts } from "../src/app/builder/chart-library/joined-charts";
import type { LibraryCard } from "../src/app/builder/chart-library/chart-library-session";
import { prepareProtectedIntervalEdit } from "../src/app/builder/chart-library/protected-interval-editor-draft";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { intervalChartWorkHeader, intervalChartWorkMode } from "../src/shared/charts/chart-work-document";
import { defaultChartAppearance, readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { createProtectedIntervalDocument, serializeProtectedIntervalDocument, type ProtectedIntervalDocument } from "../src/shared/charts/protected-interval-document";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode, writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";
import { itemsRoute } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

test("only one exact Gallery open plus interval marker can request a protected interval", () => {
  const url = (query: string) => new URL("http://localhost/builder/charts?" + query);
  assert.deepEqual(galleryOpenIntent(url("open=exact")), { id: "exact", protectedInterval: false });
  assert.deepEqual(galleryOpenIntent(url("open=exact&protected=interval")), { id: "exact", protectedInterval: true });
  for (const query of ["protected=interval", "open=exact&protected=box", "open=exact&open=other&protected=interval",
    "open=bad%20id&protected=interval", "open=exact&protected=interval&protected=interval"]) {
    assert.equal(galleryOpenIntent(url(query)), undefined, query);
  }
});

test("Gallery joined session keeps interval explicit, verifies one edit receipt, undoes exactly and cold-opens without leaking portable IDs", async () => {
  const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new(path: string) => DatabaseSync };
  const db = new sqlite.DatabaseSync(":memory:");
  const store = Object.assign(Object.create(WorkStore.prototype), { db, rootDirectory: "/synthetic-gallery-in-memory" }) as WorkStore;
  const routes = workRoutes(store, true);
  const library = "synthetic-private-library", sourceId = "synthetic-private-source", id = "selected-interval";
  const baseUrl = "http://localhost/builder/charts";
  const fakeWindow = { location: { href: baseUrl }, history: {
    state: null, replaceState(_state: unknown, _unused: string, url: string) { fakeWindow.location.href = new URL(url, baseUrl).href; },
  }, addEventListener() {}, removeEventListener() {} };
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const fakeStorage = { length: 0, key: () => null, getItem: () => null, setItem() { throw new Error("attempted cache write"); } };
  const oldFetch = globalThis.fetch;
  const traffic: { path: string; private: boolean; method: string }[] = [];
  let dropNextAck = false;
  const seen: LibraryCard[] = [];
  const openSession = () => joinedCharts(card => seen.push(card), () => {});
  async function settle(session: ReturnType<typeof openSession>) {
    await Promise.all(session.pending());
  }

  try {
    db.exec(`PRAGMA user_version=5; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF;
      CREATE TABLE revisions(id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
      operation_id TEXT NOT NULL UNIQUE,body TEXT NOT NULL CHECK(json_valid(body)),PRIMARY KEY(id,version)) STRICT;`);
    for (const schema of [...migrationSchema, catalogSchema, ...imageSchema, metadataSchema]) db.exec(schema);

    const spec = readChartSpec(JSON.stringify({
      kind: "interval", title: "两个同名", description: "作者原句", source: "合成来源", referenceUrl: "#",
      measure: { label: "延迟", unit: "ms", format: "number", better: "lower", scale: "linear", reversed: true },
      rows: [
        { name: "同名", provider: "同厂", low: -2, value: 0, high: 5, samples: 0, rankRange: "并列 2–4" },
        { name: "同名", provider: "同厂", low: 1, value: 2, high: 8, samples: null, rankRange: "第5-7（开放）" },
      ],
    }));
    assert.equal(spec.kind, "interval");
    if (spec.kind !== "interval") return;
    const { payload } = planEditableIntervalMatrixCopy(spec, undefined, (kind, i) => kind + "-synthetic-private-" + i);
    const document = createProtectedIntervalDocument({ ...payload.draft, intervalTransfer: payload.intervalTransfer },
      { library, id: sourceId, version: 1 }, payload.draft.rowIds!, { ...defaultChartAppearance, showRegisteredAxisUnits: true });
    const original = serializeProtectedIntervalDocument(document);
    const joined = { ...sampleHeaders, "X-WildBench-Library": library, "Content-Type": "application/json" };
    const seed = async (name: string, wire: string, kind: "matrix" | "chart", headers: Record<string, string> = joined) => {
      const response = await routes.request("http://localhost/" + name, {
        method: "PUT", headers, body: JSON.stringify({ body: { id: name, document: wire, kind },
          baseVersion: 0, operationId: "seed-" + name }),
      });
      assert.equal(response.status, 200, await response.text());
    };
    await seed(sourceId, writeIntervalMatrixWorkDocument(payload), "matrix", { ...joined, [intervalMatrixWorkHeader]: intervalMatrixWorkMode });
    await seed(id, original, "chart", { ...joined, [intervalChartWorkHeader]: intervalChartWorkMode });
    const publicBody = serializeChartDocument({ spec, appearance: defaultChartAppearance });
    await seed("ordinary-chart", publicBody, "chart");

    Object.defineProperty(globalThis, "window", { value: fakeWindow, configurable: true });
    Object.defineProperty(globalThis, "localStorage", { value: fakeStorage, configurable: true });
    globalThis.fetch = async (input, init) => {
      const path = String(input).replace(apiPrefix + itemsRoute, "") || "/";
      const headers = new Headers(init?.headers);
      const method = init?.method ?? "GET";
      traffic.push({ path, method, private: headers.get(intervalChartWorkHeader) === intervalChartWorkMode });
      if (headers.get("X-WildBench-Library") !== library) return Response.json({ error: "LIBRARY_CHANGED" }, { status: 409 });
      const response = await routes.request("http://localhost" + path, init);
      if (method === "PUT" && dropNextAck) {
        dropNextAck = false;
        assert.equal(response.status, 200);
        throw new Error("synthetic lost acknowledgement");
      }
      return response;
    };
    bindLibrary(library);
    const session = openSession();
    session.refresh();
    await settle(session);
    assert.deepEqual(traffic, [{ path: "/", method: "GET", private: false }]);
    assert.equal(seen.length, 0);
    session.refresh(id);
    await settle(session);
    assert.match(session.read().error, /打开受保护区间/);
    assert.equal(traffic.some(row => row.private), false);
    session.refresh(id, { version: 2 });
    await settle(session);
    assert.match(session.read().error, /版本已变化/);
    assert.equal(traffic.some(row => row.private), false);
    session.refresh(id, { version: 1 });
    await settle(session);
    assert.equal(session.read().status, "saved", session.read().error);
    assert.equal(session.read().protectedInterval, true);
    const beforeCard = seen.at(-1)!;
    const before = session.read().base!;
    assert.deepEqual(galleryOpenIntent(new URL(fakeWindow.location.href)), { id, protectedInterval: true });
    assert.equal(fakeWindow.location.href.includes(library), false);

    const chosen = beforeCard.protectedInterval!.document.spec.rows.find(row => row.value.samples === null)!;
    const edit = prepareProtectedIntervalEdit(beforeCard.protectedInterval!, new Map([[chosen.targetRowId, { value: "3" }]]));
    assert.equal(edit.kind, "ready");
    if (edit.kind !== "ready") return;
    dropNextAck = true;
    assert.equal(await session.saveProtectedInterval(beforeCard, before, edit.next), true, session.read().error);
    assert.equal(traffic.filter(row => row.method === "PUT").length, 1);
    assert.equal(traffic.filter(row => row.path.endsWith("/receipt") && row.private).length, 1);
    const edited = seen.at(-1)!;
    assert.equal(edited.spec.kind, "interval");
    if (edited.spec.kind !== "interval") return;
    assert.deepEqual(edited.spec.rows.map(row => [row.value, row.samples, row.rankRange]),
      [[0, 0, "并列 2–4"], [3, null, "第5-7（开放）"]]);
    const json = serializeChartDocument({ spec: edited.spec, appearance: edited.appearance });
    for (const marker of [library, sourceId, "privateOrigin", "targetRowId", chosen.targetRowId, "synthetic-private-"]) {
      assert.equal(json.includes(marker), false, marker);
    }
    assert.deepEqual(readChartDocument(json).spec, edited.spec);
    assert.equal(await session.saveProtectedInterval(beforeCard, before, edit.next), false);

    const cold = openSession();
    const link = galleryOpenIntent(new URL(fakeWindow.location.href))!;
    cold.refresh(link.id, link.protectedInterval ? {} : undefined);
    await settle(cold);
    assert.equal(cold.read().base?.version, 2, cold.read().error);
    assert.deepEqual(seen.at(-1)?.protectedInterval?.privateOrigin, document.privateOrigin);

    session.undo();
    await settle(session);
    assert.equal(session.read().base?.version, 3, session.read().error);
    assert.equal(store.get(id)?.body.document, original);
    assert.equal(store.get(sourceId)?.version, 1);
    assert.equal(traffic.filter(row => row.method === "PUT").length, 2);
    assert.ok(traffic.filter(row => row.method === "PUT").every(row => row.private));

    const next: ProtectedIntervalDocument = structuredClone(document);
    next.document.spec.rows[1].value.value = 4;
    const v3 = session.read().base!;
    const v3Card = seen.at(-1)!;
    store.save({ id, body: { id, kind: "chart", document: serializeProtectedIntervalDocument(next) }, baseVersion: 3,
      operationId: "same-body-other-editor" }, undefined, undefined, library);
    assert.equal(await session.saveProtectedInterval(v3Card, v3, next), false);
    assert.equal(traffic.filter(row => row.method === "PUT").length, 2);
    assert.equal(store.get(id)?.version, 4);

    cold.refresh("ordinary-chart");
    await settle(cold);
    assert.equal(cold.read().status, "saved", cold.read().error);
    assert.equal(cold.read().protectedInterval, undefined);
    assert.equal(galleryOpenIntent(new URL(fakeWindow.location.href)), undefined);
    assert.equal(seen.at(-1)?.protectedInterval, undefined);
  } finally {
    bindLibrary();
    globalThis.fetch = oldFetch;
    if (windowDescriptor) Object.defineProperty(globalThis, "window", windowDescriptor);
    else Reflect.deleteProperty(globalThis, "window");
    if (storageDescriptor) Object.defineProperty(globalThis, "localStorage", storageDescriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
    store.close();
  }
});
