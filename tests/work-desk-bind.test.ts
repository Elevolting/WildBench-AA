import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "desk-bind-"));
  const library = join(dir, "isolated");
  const original = process.env;
  process.env = { ...original, WILDBENCH_SAMPLE_DIR: library, WILDBENCH_PROFILE: "preview" };
  t.after(() => {
    process.env = original;
    rmSync(dir, { recursive: true, force: true });
  });
  return library;
}

test("an occupied address must not initialize a directory or mark an existing database", async t => {
  const library = fixture(t);
  const blocker = createServer().listen(0, "127.0.0.1");
  t.after(() => { blocker.close(); });
  await once(blocker, "listening");
  const port = (blocker.address() as AddressInfo).port;
  const bind = () => once(startServer(process.cwd(), null, port), "listening");
  process.env.WILDBENCH_SAMPLE_MODE = "new";
  await assert.rejects(bind(), { code: "EADDRINUSE" });
  assert.equal(existsSync(library), false);

  new WorkStore(library).close();
  const file = join(library, "workspace.sqlite");
  const bytes = readFileSync(file);
  const previous = readdirSync(library).sort();
  process.env.WILDBENCH_SAMPLE_MODE = "existing";
  await assert.rejects(bind(), { code: "EADDRINUSE" });
  assert.deepEqual(readdirSync(library).sort(), previous);
  assert.deepEqual(readFileSync(file), bytes);
});

test("a failed library open rejects readiness and releases the real listener", async t => {
  const library = fixture(t);
  new WorkStore(library).close();
  writeFileSync(join(library, "workspace-id"), "broken");
  process.env.WILDBENCH_SAMPLE_MODE = "existing";
  const listener = startServer(process.cwd(), null, 0);
  await assert.rejects(once(listener, "listening"), /Invalid work library identity/);
  assert.equal(listener.listening, false);
  assert.equal(listener.address(), null);
});
