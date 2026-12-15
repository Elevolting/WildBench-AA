import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";

test("the local launcher revalidates a route shell but keeps fingerprinted resources immutable", async t => {
  const root = mkdtempSync(join(tmpdir(), "wb-route-cache-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "builder"));
  mkdirSync(join(root, "_next", "static"), { recursive: true });
  writeFileSync(join(root, "builder", "studio.html"), "<p>old</p>");
  writeFileSync(join(root, "_next", "static", "app.hash.js"), "1");
  writeFileSync(join(root, "item.svg"), "<svg/>");
  const app = createServerApp({ version: "test", buildId: "A" }, root);
  for (const path of ["/builder/studio", "/builder/studio/", "/builder/studio.html"]) {
    const res = await app.request(path);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Cache-Control"), "no-cache");
    assert.equal(await res.text(), "<p>old</p>");
  }
  writeFileSync(join(root, "builder", "studio.html"), "<p>new</p>");
  assert.equal(await (await app.request("/builder/studio")).text(), "<p>new</p>");
  const js = await app.request("/_next/static/app.hash.js");
  assert.equal(js.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
  assert.equal((await app.request("/item.svg")).headers.get("Cache-Control"), null);
  assert.equal((await app.request("/missing")).status, 404);
});
