import assert from "node:assert/strict";
import { test } from "node:test";
import { blockRepeatedUseCaseEnter, createUseCaseEnterGuard } from "../src/app/builder/_catalog/description-enter";

const enter = { key: "Enter", repeat: false, isComposing: false, keyCode: 13 };

test("model purpose allows a new Enter but blocks a held Enter that followed dialog focus", () => {
  assert.equal(blockRepeatedUseCaseEnter(enter), false);
  assert.equal(blockRepeatedUseCaseEnter({ ...enter, repeat: true }), true);
  assert.equal(blockRepeatedUseCaseEnter(enter), false);
});

test("model purpose never intercepts IME confirmation or ordinary editing keys", () => {
  const repeat = { ...enter, repeat: true };
  assert.equal(blockRepeatedUseCaseEnter({ ...repeat, isComposing: true }), false);
  assert.equal(blockRepeatedUseCaseEnter({ ...repeat, keyCode: 229 }), false);
  for (const key of ["Escape", " ", "Tab", "Backspace", "x", "Process"]) {
    assert.equal(blockRepeatedUseCaseEnter({ ...repeat, key }), false);
  }
});

const key = { ...enter, code: "Enter" };

test("composition Enter keeps the native key but not its implicit click/submit, with either end order", () => {
  for (const endFirst of [true, false]) {
    const guard = createUseCaseEnterGuard<string>();
    guard.start("purpose");
    assert.equal(guard.down("purpose", { ...key, isComposing: true }), false);
    if (endFirst) guard.end();
    assert.equal(guard.blocksSave("purpose"), true);
    assert.equal(guard.blocksSave("summary"), false);
    assert.equal(guard.blocksSave(null), false);
    guard.up(key);
    assert.equal(guard.blocksSave("purpose"), false);
    if (!endFirst) guard.end();
    assert.equal(guard.down("purpose", key), false);
    assert.equal(guard.blocksSave("purpose"), false);
  }
});

test("IME Enter variants never swallow ordinary typing or a fresh save after missing keyup", () => {
  const guard = createUseCaseEnterGuard<string>();
  for (const ime of [{ ...key, isComposing: true }, { ...key, keyCode: 229 },
    { ...key, key: "Process", code: "NumpadEnter", keyCode: 229 }]) {
    for (const reset of ["next", "pointer", "blur"]) {
      assert.equal(guard.down("purpose", ime), false);
      assert.equal(guard.blocksSave("purpose"), true);
      if (reset === "next") assert.equal(guard.down("purpose", key), false);
      else if (reset === "pointer") guard.pointer();
      else guard.blur();
      assert.equal(guard.blocksSave("purpose"), false);
    }
  }
  guard.start("purpose");
  assert.equal(guard.down("purpose", { ...key, key: "Process", code: "KeyX", keyCode: 229 }), false);
  assert.equal(guard.blocksSave("purpose"), false);
  assert.equal(guard.down("purpose", { ...key, repeat: true }), false);
  assert.equal(guard.blocksSave("purpose"), true);
  guard.end();
  assert.equal(guard.down("purpose", { ...key, repeat: true }), true);
  assert.equal(guard.blocksSave("purpose"), false);
});
