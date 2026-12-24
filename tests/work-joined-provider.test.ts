import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { captureProvider, getCustomProvider, editCustomProvider } from "../src/app/builder/custom-logos";
import { catalogState, closeCatalog, openCatalog, refreshCatalog, undoCatalog } from "../src/app/builder/joined-catalog";
import { findCatalogProvider } from "../src/shared/catalog/provider-catalog";
import { readProviders } from "../src/app/builder/provider-recovery";

const name = "合成蓝图";
const base = { color: "#3467ac", alias: "旧厂商", logo: null };
for (const mode of ["upload", "builtin-default", "stale", "race", "late", "proof", "lost", "absent", "normal", "undo", "aba"]) {
  test("provider identity and receipt: " + mode, async t => {
    const dir = mkdtempSync(join(tmpdir(), "provider-test-"));
    const db = new WorkStore(join(dir, "isolated"));
    const library = libraryIdentity(db).id;
    const app = createServerApp({ version: "test", buildId: "synthetic" }, null, db);
    const saved = globalThis.fetch;
    const records = new Map<string, string>();
    const globals = {
      window: new EventTarget(), localStorage: {
        get length() { return records.size; },
        key: (i: number) => [...records.keys()][i],
        getItem: (k: string) => records.get(k) ?? null,
        setItem: (k: string, v: string) => records.set(k, v), removeItem: (k: string) => records.delete(k),
      },
    };
    for (const [key, value] of Object.entries(globals)) {
      const prior = Object.getOwnPropertyDescriptor(globalThis, key);
      Object.defineProperty(globalThis, key, { configurable: true, value });
      t.after(() => {
        if (prior) Object.defineProperty(globalThis, key, prior);
        else Reflect.deleteProperty(globalThis, key);
      });
    }
    t.after(() => {
      closeCatalog(); bindLibrary(); globalThis.fetch = saved;
      db.close(); rmSync(dir, { recursive: true, force: true });
    });
    bindLibrary(library);
    const api: typeof fetch = async (url, init) => app.request(String(url), init);
    globalThis.fetch = api;
    await openCatalog(library);
    await editCustomProvider(name, null, { kind: "create", ...base });
    const id = catalogState()!.providerIds.get(name)!;
    if (mode === "upload") {
      const builtin = findCatalogProvider("Gumloop")!.name;
      const logo = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>').toString("base64");
      const held = captureProvider(builtin, null);
      bindLibrary("other-library");
      bindLibrary(library);
      await assert.rejects(editCustomProvider(builtin, null, { kind: "logo", logo }, undefined, held), /工作库已切换/);
      const beforeRefresh = captureProvider(builtin, null);
      await refreshCatalog();
      await assert.rejects(editCustomProvider(builtin, null, { kind: "logo", logo }, undefined, beforeRefresh), /资料来源已切换/);
      assert.equal(catalogState()!.providerIds.has(builtin), false);
      assert.equal(db.get(id)?.version, 1);
      assert.equal(records.size, 0);
      await editCustomProvider(builtin, null, { kind: "logo", logo }, undefined, captureProvider(builtin, null));
      assert.equal(getCustomProvider(builtin)?.logo, logo);
      assert.equal(db.get(catalogState()!.providerIds.get(builtin)!)?.version, 1);
      return;
    }
    if (mode === "builtin-default") {
      const builtin = findCatalogProvider("Gumloop")!;
      const prior = catalogState()!.undo;
      assert.ok(prior);
      assert.equal(getCustomProvider(builtin.name), null);
      const requests: string[] = [];
      globalThis.fetch = async (url, init) => {
        requests.push(String(url));
        return api(url, init);
      };
      // The settings form normalizes the untouched catalog alias to the empty override.
      await editCustomProvider(builtin.name, null, { kind: "alias", alias: "" });
      assert.deepEqual(requests, []);
      assert.equal(records.size, 0);
      assert.equal(catalogState()!.undo, prior);
      assert.equal(catalogState()!.providerIds.has(builtin.name), false);
      assert.equal(db.get(id)?.version, 1);
      return;
    }
    if (mode === "undo") await editCustomProvider(name, getCustomProvider(name), { kind: "color", color: "#888888" });
    const selected = getCustomProvider(name);
    const submit = () => mode === "undo" ? undoCatalog() :
      editCustomProvider(name, selected, { kind: "alias", alias: "旧窗口" });
    const peer = () => {
      const { body, version } = db.get(id)!;
      const other = mode === "aba" ? { ...body, document: JSON.stringify({ ...base, name, alias: "中间值" }) } :
        { ...body, catalogRemoved: true };
      db.save({ id, baseVersion: version, operationId: crypto.randomUUID(), body: other });
      db.save({ id, baseVersion: version + 1, operationId: crypto.randomUUID(), body });
    };
    const writes: string[] = [];
    if (["stale", "undo", "aba"].includes(mode)) peer();
    globalThis.fetch = async (url, init) => {
      const write = init?.method === "PUT";
      if (write) {
        writes.push(JSON.parse(String(init.body)).operationId);
        if (mode === "race") peer();
        if (mode === "absent" && writes.length === 1) throw new Error("offline");
      }
      const response = await api(url, init);
      if (write && mode === "lost") throw new Error("dropped reply");
      if ((write && mode === "late") || (mode === "proof" && String(url).endsWith("/receipt") && writes.length === 1)) peer();
      return response;
    };
    if (["normal", "absent", "lost"].includes(mode)) {
      if (mode === "absent") await assert.rejects(submit());
      await submit();
      assert.equal(db.get(id)?.version, 2);
      assert.equal(writes.length, mode === "absent" ? 2 : 1);
      assert.equal(new Set(writes).size, 1);
      assert.equal(getCustomProvider(name)?.alias, "旧窗口");
      assert.equal(records.size, 0);
    } else {
      await assert.rejects(submit());
      assert.equal(db.get(id)?.version, ["late", "proof", "undo"].includes(mode) ? 4 : 3);
      assert.equal(writes.length, ["race", "late", "proof"].includes(mode) ? 1 : 0);
      assert.equal(catalogState()?.undo, undefined);
      const { list } = readProviders(library, "");
      assert.equal(list.length, mode === "undo" ? 0 : 1);
      if (list.length) {
        assert.equal(list[0].entry.draft?.alias, "旧窗口");
        assert.equal(list[0].entry.id, id);
        assert.equal(list[0].entry.baseVersion, 1);
        if (writes.length) assert.equal(list[0].entry.operationId, writes[0]);
      }
      assert.equal(readProviders(library, "different").list.length, 0);
      assert.equal(readProviders("other", "").list.length, 0);
    }
  });
}
