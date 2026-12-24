import assert from "node:assert/strict";
import { test } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute } from "../src/shared/work-items";
import { workRoute, workHeadHeader, sampleHeaders } from "../src/shared/work-library";
import { temporaryWorkStores } from "./temporary-work-stores";

test("live export checks the same active head as MCP without listing titles, bodies, or siblings", async t => {
  const { dir, open } = temporaryWorkStores(t, "wa-live-head-");
  const store = open(dir);
  const { id: library } = libraryIdentity(store);
  const app = createServerApp({ version: "test", buildId: "head" }, null, store);
  const root = "http://localhost" + apiPrefix;
  const id = "work-a";
  for (const key of [id, "work-b"]) {
    store.save({ id: key, baseVersion: 0, operationId: "first-" + key, body: { id: key, title: "local work " + key } });
  }
  const target = { ...sampleHeaders, [workHeadHeader]: id };
  const headers = { ...target, "X-WildBench-Library": library };
  assert.equal((await app.request(root + workRoute, { headers: target })).status, 403);
  const get = (path: string) => app.request(root + path, { headers });
  const result = await get(workRoute);
  assert.equal(result.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await result.json(), { items: [{ ...store.visibleWorkHead(id, library), trashed: false }] });
  assert.deepEqual(await (await get(itemsRoute)).json(), { items: [] });
  assert.equal((await get(workRoute + "?order=edited")).status, 400);
  store.trash(id, 1, true, library);
  assert.deepEqual(await (await get(workRoute)).json(), { items: [] });
});
