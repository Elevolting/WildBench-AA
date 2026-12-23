import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// The gallery handlers close over current React state. Exercise their actual source,
// not a reimplementation, without starting React, the network, a browser, or SQLite.
// The regular npm test command runs at the repository root. No external script is read.
const filename = "src/app/builder/chart-library/chart-library.tsx";
const source = ts.createSourceFile(filename, readFileSync(resolve(filename), "utf8"),
  ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
const attrs = new Map<string, ts.JsxAttributes>();
const scalars = new Map<string, ts.Expression>();
let close: ts.FunctionDeclaration | undefined;
function walk(n: ts.Node) {
  if (ts.isJsxOpeningElement(n) && n.tagName.getText(source) === "button") {
    const id = n.attributes.properties.find((p): p is ts.JsxAttribute =>
      ts.isJsxAttribute(p) && p.name.getText(source) === "id")?.initializer;
    if (id && ts.isStringLiteral(id) && /^joined-chart-(refresh|undo|fork)$/.test(id.text)) {
      assert.ok(!attrs.has(id.text), "duplicate command: " + id.text);
      attrs.set(id.text, n.attributes);
    }
  }
  if (ts.isFunctionDeclaration(n) && n.name?.text === "closeTitle") { assert.ok(!close); close = n; }
  if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer &&
      ["matchesTitleOwner", "displacedTitle", "inlineTitle"].includes(n.name.text)) {
    assert.ok(!scalars.has(n.name.text)); scalars.set(n.name.text, n.initializer);
  }
  ts.forEachChild(n, walk);
}
walk(source);
type Scope = Record<string, unknown>;
function js(expr: ts.Node, scope: Scope) {
  const result = ts.transpileModule("(" + expr.getText(source) + ")", {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
    reportDiagnostics: true,
  });
  assert.equal(result.diagnostics?.length ?? 0, 0);
  return runInNewContext(result.outputText, scope, {
    timeout: 1000, contextCodeGeneration: { strings: false, wasm: false },
  });
}
function prop(key: string, name: string) {
  const a = attrs.get("joined-chart-" + key)?.properties.find((p): p is ts.JsxAttribute =>
    ts.isJsxAttribute(p) && p.name.getText(source) === name)?.initializer;
  assert.ok(a && ts.isJsxExpression(a) && a.expression, key + "." + name);
  return a.expression;
}
function scalar(name: string, scope: Scope) {
  const n = scalars.get(name); assert.ok(n, name); return js(n, scope);
}
function fixture(draft: boolean, dirty = false) {
  const work = { base: { id: "a", version: 2 }, undo: {}, dirty };
  const calls: string[] = [];
  const editingTitle = { current: draft };
  const scope = {
    blankDraft: undefined, newDraftActive: { current: false },
    work, editingTitle, titleEdit: draft ? { library: "L", id: "a", version: 2, value: "私有临时输入" } : undefined,
    current: { id: "a" }, library: { identity: { id: "L" } },
    shared: { read: () => work, pending: () => [], viewLibrary: () => "L",
      refresh: () => calls.push("refresh"), save: () => calls.push("fork"), undo: () => calls.push("undo") },
    busy: false, editorDirty: false, refreshReading: false, pendingEdit: false, protectedCard: false,
    canRestoreTemplate: false, hasPendingDraft: { current: false }, logoWrites: { pending: false },
    pendingSaves: () => [], setEditor() {}, setError() {}, latestImport: { current: 0 },
    window: { confirm: () => true },
  };
  return { scope, calls };
}

for (const key of ["refresh", "undo", "fork"]) {
  test("saved gallery command: typed title blocks " + key + " without dispatch", () => {
    const { scope, calls } = fixture(true);
    assert.equal(js(prop(key, "disabled"), scope), true);
    // Simulate the transient before React renders the disabled button: the live ref must still win.
    scope.titleEdit = undefined;
    js(prop(key, "onClick"), scope)({ detail: 1 });
    assert.deepEqual(calls, []);
  });
  test("saved gallery command: existing valid " + key + " still dispatches when no title is being edited", () => {
    const { scope, calls } = fixture(false);
    assert.equal(js(prop(key, "disabled"), scope), false);
    js(prop(key, "onClick"), scope)({ detail: 1 });
    assert.deepEqual(calls, [key]);
  });
}
test("refresh rechecks the live title after confirming discard of an unrelated dirty preview", () => {
  const { scope, calls } = fixture(false, true); let prompts = 0;
  scope.window.confirm = () => { prompts++; scope.editingTitle.current = true; return true; };
  js(prop("refresh", "onClick"), scope)({ detail: 1 });
  assert.equal(prompts, 1); assert.deepEqual(calls, []);
});

test("cancel restores focus only to its still usable source button on the next frame", () => {
  assert.ok(close);
  for (const change of ["none", "library", "work", "version", "detached", "disabled", "new-title"]) {
    let deferred: (() => void) | undefined, focused = 0, cleared = 0, lib = "L";
    const { scope } = fixture(true);
    const button = { isConnected: true, disabled: false, focus: () => focused++ };
    scope.shared.viewLibrary = () => lib;
    const stop = js(close, { ...scope, setTitleEdit: (value: unknown) => { assert.equal(value, undefined); cleared++; },
      titleTrigger: { current: button }, requestAnimationFrame: (fn: () => void) => { deferred = fn; } });
    stop(true); assert.equal(cleared, 1); assert.equal(focused, 0); assert.equal(scope.editingTitle.current, false);
    if (change === "library") lib = "B";
    if (change === "work") scope.work.base.id = "b";
    if (change === "version") scope.work.base.version++;
    if (change === "detached") button.isConnected = false;
    if (change === "disabled") button.disabled = true;
    if (change === "new-title") scope.editingTitle.current = true;
    assert.ok(deferred); deferred(); assert.equal(focused, change === "none" ? 1 : 0, change);
  }
});
test("a confirmed different work or library cannot render the preceding title draft", () => {
  for (const drift of ["none", "work", "library", "loading"]) {
    const { scope } = fixture(true);
    const work = { ...scope.work, status: drift === "loading" ? "loading" : "saved" };
    if (drift === "work" || drift === "loading") { scope.current.id = "b"; work.base.id = "b"; }
    if (drift === "library") scope.library.identity.id = "B";
    const here = { ...scope, work, canEditTitle: false, startTitle() {}, keepTitle() {}, closeTitle() {}, setTitleEdit() {} };
    const matchesTitleOwner = scalar("matchesTitleOwner", here);
    const s = { ...here, matchesTitleOwner };
    const inline = scalar("inlineTitle", s);
    assert.equal(inline.value, drift === "none" ? "私有临时输入" : undefined);
    assert.equal(scalar("displacedTitle", s), drift === "work" || drift === "library");
  }
});
