import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyExportHead } from "../src/app/builder/live-export-head";
import { bindLibrary } from "../src/app/builder/work-session-headers";

for (const kind of ["ranking", "matrix", "chart"] as const) {
  const label = kind === "chart" ? "Chart library" : `Studio ${kind}`;
  test(`${label}: a save receipt is not proof of the current live export head`, async () => {
    const scope = { library: "fixture", kind, id: "work-a", version: 41 };
    const row = { id: scope.id, kind, version: scope.version, title: "同名", trashed: false };
    const sibling = { ...row, id: "work-b" };
    const url = kind === "ranking" ? "/api/v1/work-library" : "/api/v1/work-items";
    const original = globalThis.fetch;
    let reply = () => Response.json({ items: [sibling, row] });
    let calls = 0;
    bindLibrary(scope.library);
    globalThis.fetch = async (path, options) => {
      calls++;
      assert.equal(path, url);
      assert.equal(options?.method ?? "GET", "GET");
      assert.equal(options?.cache, "no-store");
      assert.equal(new Headers(options?.headers).get("X-WildBench-Library"), scope.library);
      assert.equal(new Headers(options?.headers).get("X-WildBench-Head-Id"), scope.id);
      return reply();
    };
    try {
      await verifyExportHead(scope);
      for (const items of [[sibling], [row, row], [{ ...row, trashed: true }], [{ ...row, kind: kind === "chart" ? "matrix" : "chart" }],
        [{ ...row, version: 40 }], [{ ...row, version: 42 }, sibling]]) {
        reply = () => Response.json({ items });
        await assert.rejects(verifyExportHead(scope), /工作库/);
      }
      reply = () => new Response(null, { status: 503 });
      await assert.rejects(verifyExportHead(scope), /无法核实.*HTTP 503/);
      reply = () => Response.json({ items: [{ ...row, version: "41" }] });
      await assert.rejects(verifyExportHead(scope), /工作库回复缺少/);
      reply = () => {
        bindLibrary("other");
        bindLibrary(scope.library);
        return Response.json({ items: [row] });
      };
      await assert.rejects(verifyExportHead(scope), /工作库或作品/);
      reply = () => {
        bindLibrary("other");
        return Response.json({ items: [row] });
      };
      await assert.rejects(verifyExportHead(scope), /工作库或作品/);
      await assert.rejects(verifyExportHead(scope), /工作库或作品/);
      assert.equal(calls, 11);
    } finally {
      bindLibrary();
      globalThis.fetch = original;
    }
  });
}
