import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { galleryFocusAction } from "../src/app/builder/chart-library/use-gallery-edit-focus";
import { bindLibrary, joinedHeaders, pinWorkDestination } from "../src/app/builder/work-session-headers";

// The gallery handlers close over current React state. Exercise their actual source,
// not a reimplementation, without starting React, the network, a browser, or SQLite.
// The regular npm test command runs at the repository root. No external script is read.
const modules = ["gallery-joined-toolbar.tsx", "use-gallery-quick-edit.tsx", "use-gallery-edit-focus.ts"];
const attrs = new Map<string, ts.JsxAttributes>();
const scalars = new Map<string, ts.Expression>();
let close: ts.FunctionDeclaration | undefined;
let focus: ts.ArrowFunction | undefined;
function walk(n: ts.Node) {
  if (ts.isJsxOpeningElement(n) && n.tagName.getText() === "button") {
    const id = n.attributes.properties.find((p): p is ts.JsxAttribute =>
      ts.isJsxAttribute(p) && p.name.getText() === "id")?.initializer;
    if (id && ts.isStringLiteral(id) && /^joined-chart-(refresh|undo|fork)$/.test(id.text)) {
      assert.ok(!attrs.has(id.text), "duplicate command: " + id.text);
      attrs.set(id.text, n.attributes);
    }
  }
  if (ts.isFunctionDeclaration(n) && n.name?.text === "close") { assert.ok(!close); close = n; }
  if (ts.isCallExpression(n) && n.expression.getText() === "useLayoutEffect" && ts.isArrowFunction(n.arguments[0])) {
    assert.ok(!focus); focus = n.arguments[0];
  }
  if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer &&
      ["matches", "displacedTitle", "inlineTitle"].includes(n.name.text)) {
    assert.ok(!scalars.has(n.name.text)); scalars.set(n.name.text, n.initializer);
  }
  ts.forEachChild(n, walk);
}
for (const name of modules) {
  const path = resolve("src/app/builder/chart-library", name);
  walk(ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX));
}
type Scope = Record<string, unknown>;
function js(expr: ts.Node, scope: Scope) {
  const result = ts.transpileModule("(" + expr.getText() + ")", {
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
    ts.isJsxAttribute(p) && p.name.getText() === name)?.initializer;
  assert.ok(a && ts.isJsxExpression(a) && a.expression, key + "." + name);
  return a.expression;
}
function scalar(name: string, scope: Scope) {
  const n = scalars.get(name); assert.ok(n, name); return js(n, scope);
}
function fixture(draft: boolean, dirty: boolean) {
  const work = { base: { id: "a", version: 2 }, undo: {}, dirty };
  const calls: string[] = [];
  const editing = { current: draft };
  const isEditing = () => editing.current;
  const scope = {
    blank: false, quick: { active: draft }, work, editing, hasInput: isEditing, isEditing,
    current: { id: "a" }, library: "L",
    shared: { read: () => work, pending: () => [], refresh: () => calls.push("refresh"),
      fork: (card: { id: string }) => { assert.equal(card.id, "a"); calls.push("fork"); }, undo: () => calls.push("undo") },
    busy: false, editorDirty: false, refreshReading: false, pendingEdit: false, protectedCard: false,
    canRestoreTemplate: false, logoWrites: { pending: false }, pendingSaves: () => [], reset() {},
    window: { confirm: () => true },
  };
  return { scope, calls };
}

for (const key of ["refresh", "undo", "fork"]) {
  test("saved gallery command: typed title blocks " + key + " without dispatch", () => {
    const { scope, calls } = fixture(true, false);
    assert.equal(js(prop(key, "disabled"), scope), true);
    // Simulate the transient before React renders the disabled button: the live ref must still win.
    scope.quick.active = false;
    js(prop(key, "onClick"), scope)({ detail: 1 });
    assert.deepEqual(calls, []);
  });
  test("saved gallery command: existing valid " + key + " still dispatches when no title is being edited", () => {
    const { scope, calls } = fixture(false, false);
    assert.equal(js(prop(key, "disabled"), scope), false);
    js(prop(key, "onClick"), scope)({ detail: 1 });
    assert.deepEqual(calls, [key]);
  });
}
test("refresh rechecks the live title after confirming discard of an unrelated dirty preview", () => {
  const { scope, calls } = fixture(false, true); let prompts = 0;
  scope.window.confirm = () => { prompts++; scope.editing.current = true; return true; };
  js(prop("refresh", "onClick"), scope)({ detail: 1 });
  assert.equal(prompts, 1); assert.deepEqual(calls, []);
});

test("cancel restores focus only to a usable control of this visit and revision", t => {
  assert.ok(close && focus);
  const previous = joinedHeaders()["X-WildBench-Library"];
  t.after(() => bindLibrary(previous));
  const draft = { id: "a", library: "L", version: 2 };
  const body = {};
  for (const change of ["none", "library", "rejoin", "work", "version", "detached", "disabled", "inert", "other-focus", "new-title"]) {
    bindLibrary("L");
    const { scope } = fixture(true, false);
    let focused = 0, cleared = 0;
    const button = { isConnected: change !== "detached", matches: () => change === "disabled",
      closest: () => change === "inert", focus: () => focused++ };
    const request = { id: "a", version: 2, saving: false, here: pinWorkDestination("L"), target: () => button };
    const pending: { current: typeof request | null } = { current: null };
    const stop = js(close, { ...scope, base: scope.work.base, edit: { kind: "title", draft },
      setEdit: (value: undefined) => { assert.equal(value, undefined); cleared++; },
      returnFocus: (id: string, target: () => typeof button) => { pending.current = { ...request, id, target }; } });
    stop(request.target);
    assert.equal(cleared, 1); assert.equal(focused, 0); assert.equal(scope.editing.current, false);
    if (change === "library" || change === "rejoin") bindLibrary("B");
    if (change === "rejoin") bindLibrary("L");
    if (change === "work") scope.work.base.id = "b";
    if (change === "version") scope.work.base.version++;
    if (change === "new-title") scope.editing.current = true;
    const document = { body, activeElement: change === "other-focus" ? {} : body, hasFocus: () => true };
    const commit = js(focus, { galleryFocusAction, document, id: "a", pending, editing: scope.isEditing,
      session: { read: () => ({ ...scope.work, status: "saved" }) } });
    commit(); commit();
    assert.equal(focused, change === "none" ? 1 : 0, change);
    assert.equal(pending.current, null);
  }
});

test("an actual save can resolve one version ahead, a cancelled edit cannot", () => {
  const request = { id: "a", version: 2, saving: true, here: () => true };
  const state = { base: { id: "a", version: 3 }, status: "saved" as const, dirty: false };
  assert.equal(galleryFocusAction(request, "a", { ...state, status: "saving" }), "wait");
  assert.equal(galleryFocusAction(request, "a", state), "focus");
  assert.equal(galleryFocusAction({ ...request, saving: false }, "a", state), "discard");
  assert.equal(galleryFocusAction(request, "a", { ...state, base: { id: "a", version: 4 } }), "discard");
});

test("a confirmed different work or library cannot render the preceding title draft", () => {
  const title = { library: "L", id: "a", version: 2, value: "私有临时输入" };
  for (const drift of ["none", "work", "library", "loading", "version"]) {
    const { scope } = fixture(true, false);
    const work = { ...scope.work, status: drift === "loading" ? "loading" : "saved" };
    if (drift === "work" || drift === "loading") { scope.current.id = "b"; work.base.id = "b"; }
    if (drift === "library") scope.library = "B";
    if (drift === "version") work.base.version++;
    const here = { ...scope, work, base: work.base, owner: work.base, title, canStart: false,
      startTitle() {}, keepTitle() {}, closeTitle() {} };
    const view = { ...here, matches: scalar("matches", here) };
    const inline = scalar("inlineTitle", view);
    assert.equal(inline.value, drift === "none" ? title.value : undefined);
    assert.equal(scalar("displacedTitle", view), drift !== "none" && drift !== "loading");
  }
});
