import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { temporaryWorkStores } from "./temporary-work-stores";
import { records } from "./mcp-client";

test("MCP preflight distinguishes startup failures without writing the library or echoing arguments", t => {
  const { dir, open } = temporaryWorkStores(t, "mcp-check-");
  const libraryDir = join(dir, "local library"), output = join(dir, "export");
  mkdirSync(output);
  const store = open(libraryDir);
  const { library } = records(store);
  const flags = ["--library", libraryDir, "--id", library];
  const digest = () => createHash("sha256").update(readFileSync(join(libraryDir, "workspace.sqlite"))).digest("hex");
  const before = digest();
  function check(args: string[]) {
    const result = spawnSync(process.execPath, [join(__dirname, "mcp-stdio.js"), "--check", ...args], {
      encoding: "utf8", timeout: 10000, windowsHide: true,
    });
    assert.ifError(result.error);
    const text = result.stdout + result.stderr;
    assert.doesNotMatch(text, /mcp-check-|do-not-print|private-recipe|internal-endpoint/);
    assert.ok(!text.includes(library));
    return result;
  }
  const success = check([...flags, "--edit", "board", "--edit", "matrix", "--export-dir", output]);
  assert.equal(success.status, 0, success.stderr);
  const fields = z.object({ libraryMatched: z.literal(true), works: z.literal(3), edit: z.literal(2),
    exportDirectory: z.literal(true), browser: z.null() });
  fields.parse(JSON.parse(success.stdout));
  const bad = (args: string[], code: string) => {
    const resp = check(args);
    assert.equal(resp.status, 1);
    assert.equal(resp.stdout, "");
    z.object({ event: z.literal("mcp.start"), code: z.literal(code), message: z.string().min(6) }).parse(JSON.parse(resp.stderr));
  };
  bad([...flags, "--id", library], "DUPLICATE_OPTION");
  bad([...flags, "--edt", "do-not-print"], "UNKNOWN_OPTION");
  bad(["--library", libraryDir, "--id", "do-not-print"], "BAD_LIBRARY_ID");
  bad(["--library", output, "--id", library], "MISSING_LIBRARY");
  bad([...flags, "--approval-seconds", "0"], "APPROVAL_SECONDS");
  bad([...flags, "--browser", "do-not-print"], "BROWSER_OPTION");
  bad([...flags, "--export-dir", join(dir, "missing")], "DIRECTORY_MISSING");
  assert.equal(digest(), before);
  assert.deepEqual(readdirSync(output), []);
});
