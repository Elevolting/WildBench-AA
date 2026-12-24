// Runs entirely offline: real Gallery export hook, directory checks and file serializers.
// React lifecycle, font loading, the directory transport and final browser handoff are adapters.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const loadSource = createRequire(import.meta.url);
const builder = path.join(import.meta.dirname, "../src/app/builder");
const compiler = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true };
function js(file) {
  return ts.transpileModule(fs.readFileSync(file, "utf8"), { fileName: file, compilerOptions: compiler }).outputText;
}
function replace(t, object, key, value) {
  const old = Object.getOwnPropertyDescriptor(object, key);
  Object.defineProperty(object, key, { configurable: true, writable: true, enumerable: old?.enumerable ?? true, value });
  t.after(() => { if (old) Object.defineProperty(object, key, old); else delete object[key]; });
}
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(ready) {
  for (let i = 0; i < 100 && !ready(); i++) await tick();
  assert.ok(ready(), "the requested phase was not reached");
}

test("a saved JSON/SVG download belongs to the one joined-library binding that started it", async t => {
  for (const extension of [".ts", ".tsx"]) replace(t, loadSource.extensions, extension, (m, file) => m._compile(js(file), file));
  replace(t, loadSource.extensions, ".css", m => { m.exports = {}; });
  const { bindLibrary } = loadSource(path.join(builder, "work-session-headers"));
  const { downloadJson } = loadSource(path.join(builder, "download-json"));
  const { defaultChartAppearance, serializeChartDocument } = loadSource(path.join(builder, "../../shared/charts/chart-document"));
  const { spec } = loadSource(path.join(builder, "chart-library/bullet-example")).bulletExample;
  const doc = { spec, appearance: defaultChartAppearance };
  const A = "sample-library-a", B = "sample-library-b", id = "saved-chart";
  const work = { status: "saved", dirty: false, base: { id, version: 7, body: { kind: "chart", id } } };
  t.after(() => bindLibrary(undefined));
  let files, errors, reads;
  const urls = new Map();
  replace(t, URL, "createObjectURL", blob => { const url = "blob:fixture/" + urls.size; urls.set(url, blob); return url; });
  replace(t, globalThis, "window", { clearTimeout, setTimeout: (f, ms) => ms === 1000 ? 0 : setTimeout(f, ms) });
  replace(t, globalThis, "document", { createElement(tag) {
    assert.equal(tag, "a");
    return { click() { files.push({ name: this.download, blob: urls.get(this.href) }); } };
  } });
  // Intentionally let even an aborted request resolve: late transports cannot revive an old intent.
  replace(t, globalThis, "fetch", (url, init) => new Promise(resolve => {
    assert.equal(init.method ?? "GET", "GET");
    assert.ok(url.endsWith("/work-items")); assert.equal(init.cache, "no-store");
    assert.equal(init.headers["X-WildBench-Library"], A);
    reads.push({ signal: init.signal, reply(version) {
      resolve({ ok: true, json: async () => ({ items: [{ id, kind: "chart", version, trashed: false }] }) });
    } });
  }));
  const fakeReact = { useRef: current => ({ current }), useState: initial => [initial, next => { if (next?.message) errors.push(next.message); }],
    useMemo: fn => fn(), useLayoutEffect() {} };
  const hookFile = path.join(builder, "chart-library/use-chart-image.ts");
  const local = createRequire(hookFile), exports = {};
  // Supply only the React/host ports; binding, head verification, scene and SVG serialization are real.
  const ports = { react: fakeReact, "../previous-png-copy-notice": { usePreviousCopyStore: () => ({}) },
    "../studio/publication-svg-fonts": { loadPublicationSvgFonts: async () => [] } };
  Function("require", "exports", js(hookFile))(name => Object.hasOwn(ports, name) ? ports[name] : local(name), exports);

  for (const kind of ["json", "svg"]) await t.test(kind, async () => {
    [files, errors, reads] = [[], [], []];
    bindLibrary(A);
    const hook = exports.useChartImage({ id, ...doc }, message => { if (message) errors.push(message); }, {}, A, () => work);
    hook.card.current = { isConnected: true };
    const start = () => kind === "json"
      ? hook.exportSavedJson(() => downloadJson(serializeChartDocument(doc), "chart-bullet.json"))
      : hook.saveNativeSvg({ currentTarget: {}, detail: 1 });
    start(); await until(() => reads.length === 1); reads[0].reply(7);
    await until(() => files.length === 1); await tick();
    const first = await files[0].blob.text();
    assert.ok(first.length > 0);
    if (kind === "json") assert.equal(first, serializeChartDocument(doc));
    else assert.match(first, /<svg[\s>]/);
    start(); await until(() => reads.length === 2);
    bindLibrary(B); assert.equal(reads[1].signal.aborted, true); bindLibrary(A);
    reads[1].reply(7); await tick(); await tick();
    assert.equal(files.length, 1); assert.deepEqual(errors, []);
    start(); await until(() => reads.length === 3); reads[2].reply(8);
    await until(() => errors.length === 1); assert.match(errors[0], /v7.*v8/); assert.equal(files.length, 1);
    start(); await until(() => reads.length === 4); reads[3].reply(7);
    await until(() => files.length === 2);
    assert.equal(files[1].name, files[0].name); assert.equal(await files[1].blob.text(), first);
    assert.equal(reads.length, 4); // Four explicit clicks. No automatic retry or second file.
  });

  await t.test("saved authored/transparent PNG and a not-yet-ready print page revoke the exact binding, not a later click", async () => {
    // Drive the hook's before/after directory GETs and real vector lifetime. The
    // encoder/window are controlled delivery ports; no PNG pixel or OS print claim.
    const deliveries = [], windows = [], gateExports = {};
    replace(t, window, "open", () => {
      const win = { closed: false, document: { createElement: () => ({}), body: { replaceChildren() {} } },
        close() { this.closed = true; } };
      windows.push(win); return win;
    });
    const gatePorts = { ...ports,
      "./export-chart-png": { async exportChartPng(_card, file, _background, verify, paper, guard) {
        await guard.before(guard.signal); await verify(guard.signal);
        guard.signal.throwIfAborted(); deliveries.push({ file, paper });
      } },
      "./native-print-guard": { guardNativePrint: win => () => { assert.equal(win.closed, false); deliveries.push({ printReady: true }); } },
      "./native-svg-pages-print": { showNativeSvgPages: (_win, _pages, _fonts, attempt, verify) => attempt.wait(verify) },
    };
    Function("require", "exports", js(hookFile))(name => Object.hasOwn(gatePorts, name) ? gatePorts[name] : local(name), gateExports);
    for (const method of ["savePng", "saveTransparentPng", "saveNativePdf"]) {
      bindLibrary(A); [files, errors, reads] = [[], [], []]; deliveries.length = 0; windows.length = 0;
      const hook = gateExports.useChartImage({ id, ...doc }, message => { if (message) errors.push(message); }, {}, A, () => work);
      hook.card.current = { isConnected: true };
      const click = () => hook[method]({ currentTarget: {}, detail: 1 });
      click(); await until(() => reads.length === 1); reads[0].reply(7); await until(() => reads.length === 2);
      bindLibrary(B); assert.equal(reads[1].signal.aborted, true); bindLibrary(A);
      reads[1].reply(7); await tick(); await tick(); assert.equal(deliveries.length, 0);
      if (method === "saveNativePdf") assert.equal(windows[0].closed, true);
      click(); await until(() => reads.length === 3); reads[2].reply(7); await until(() => reads.length === 4);
      reads[3].reply(7); await until(() => deliveries.length === 1);
      if (method === "saveNativePdf") assert.deepEqual(deliveries[0], { printReady: true });
      else assert.equal(deliveries[0].paper, method === "savePng" ? "authored" : "transparent");
      bindLibrary(B); await tick(); assert.deepEqual(errors, []); assert.equal(deliveries.length, 1);
      if (method === "saveNativePdf") assert.equal(windows[1].closed, false);
    }
  });
});
