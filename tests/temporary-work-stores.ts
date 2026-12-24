import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { WorkStore } from "../src/backend/work-library/store";

/** Node runs after hooks in registration order. Windows requires the handles to close first. */
export function temporaryWorkStores(t: TestContext, prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const stores: WorkStore[] = [];
  t.after(() => {
    for (const store of stores) store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function open(directory: string) {
    const store = new WorkStore(directory);
    stores.push(store);
    return store;
  }
  return { dir, open };
}
