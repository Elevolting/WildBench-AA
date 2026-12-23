import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { FigurePresetPanel } from "../src/app/builder/figure-preset-panel";
import { figureShelfError, figureStyleMessage } from "../src/app/builder/figure-presets";
import { figurePresets, readFigureStyle } from "../src/shared/figure-style";

test("personal preset actions identify their browser scope without applying a style during render", () => {
  const draft = readFigureStyle({ ...figurePresets[0].style, localOnly: true, rowColors: [{ id: "row-A", color: "#203040" }] });
  const common = { mode: "bars" as const, valid: () => assert.fail("render must not validate"), apply: () => assert.fail("render must not apply") };
  const local = renderToStaticMarkup(<FigurePresetPanel {...common} />);
  assert.match(local, /此浏览器 · 本地模式/); assert.match(local, /另存 AA 经典/);
  const scoped = renderToStaticMarkup(<FigurePresetPanel {...common} draft={draft} libraryId="synthetic-A" />);
  assert.match(scoped, /此浏览器 · 当前工作库/); assert.match(scoped, /仅覆盖本作品行或系列，不能作为整套预设另存/);
  assert.match(scoped, /id="figure-preset-save"[^>]* disabled=""/);
  assert.doesNotMatch(scoped, /row-A|synthetic-A/);
});

test("personal shelf and dialog error messages preserve the distinction between storage, format and input errors", () => {
  assert.match(figureShelfError(new DOMException("full", "QuotaExceededError")), /存储空间不足/);
  assert.match(figureShelfError(new TypeError("denied")), /无法使用本地存储/);
  assert.match(figureShelfError(new SyntaxError("broken")), /格式无法读取/);
  assert.equal(figureShelfError(new Error("请刷新预设")), "请刷新预设");
  assert.equal(figureStyleMessage(new Error("输入无效")), "输入无效");
  assert.equal(figureStyleMessage(null), "无法读写此浏览器的个人预设。");
});
