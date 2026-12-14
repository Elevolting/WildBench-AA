import { test } from "node:test";
import assert from "node:assert/strict";
import { commandBlocked, commandKey, commandsFor, destinations } from "../src/app/builder/workspace-commands";

test("workspace commands: only four existing links, search never chooses by position", () => {
  assert.deepEqual(destinations.map(x => x.href), ["/builder", "/builder/charts", "/builder/studio", "/builder/models"]);
  assert.equal(new Set(destinations.map(x => x.id)).size, 4);
  assert.deepEqual(commandsFor("  "), destinations);
  for (const [query, page] of [["总览", "builder"], ["图表", "charts"], ["矩阵 ＳＴＵＤＩＯ", "studio"], ["厂商", "models"]]) {
    assert.deepEqual(commandsFor(query).map(x => x.page), [page]);
  }
  assert.deepEqual(commandsFor("不存在的动作"), []);
});

test("workspace commands: any busy, dirty, editing or modal condition blocks", () => {
  for (let flags = 0; flags < 16; flags++) {
    assert.equal(!!commandBlocked(!!(flags & 1), !!(flags & 2), !!(flags & 4), !!(flags & 8)), flags !== 0);
  }
});

test("workspace commands: Enter never dispatches from search; IME, repeats and Esc stay local", () => {
  for (const key of ["Enter", " ", "Escape", "ArrowDown"]) {
    assert.equal(commandKey(key, true, false, true), "compose");
    assert.equal(commandKey(key, true, true, false), "compose");
  }
  assert.equal(commandKey("Enter", false, false, true), "ignore");
  assert.equal(commandKey("Enter", false, true, false), "ignore");
  assert.equal(commandKey(" ", false, true, false), "ignore");
  assert.equal(commandKey(" ", false, true, true), "native");
  assert.equal(commandKey("ArrowDown", false, false, true), "results");
  assert.equal(commandKey("ArrowDown", false, true, true), "ignore");
  assert.equal(commandKey("Escape", false, false, true), "close");
  assert.equal(commandKey("Escape", false, true, false), "ignore");
  assert.equal(commandKey("Enter", false, false, false), "native");
});
