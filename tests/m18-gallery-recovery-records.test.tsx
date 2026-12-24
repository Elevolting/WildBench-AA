import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidElement, type MouseEvent, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GalleryRecoveryRecords } from "../src/app/builder/chart-library/gallery-recovery-records";
import type { CopyIntent } from "../src/app/builder/chart-library/chart-copy-intent";
import type { ChartEdit } from "../src/app/builder/chart-library/theme-recovery";

type Options = Parameters<typeof GalleryRecoveryRecords>[0];
type Action = (event: MouseEvent<HTMLButtonElement>) => void;
function button(node: ReactNode, id: string): Action | undefined {
  if (Array.isArray(node)) return node.map(child => button(child, id)).find(Boolean);
  if (!isValidElement<{ id?: string; children?: ReactNode; onClick?: Action }>(node)) return;
  return node.props.id === id ? node.props.onClick : button(node.props.children, id);
}

test("recovery records keep their own version/operation, and confirmation rechecks the live owner before clearing", t => {
  const copy: CopyIntent = { library: "sample", source: "a", version: 2, id: "copy-a", operationId: "copy-intent", digest: "0".repeat(64) };
  const edit: ChartEdit = { raw: "synthetic record", entry: { field: "title", kind: "bullet", original: "旧名", target: "新名",
    operation: { library: "sample", id: "a", baseVersion: 2, operationId: "edit-intent" } } };
  const work: NonNullable<Options["work"]> = { rows: [], status: "saved", error: "", dirty: false,
    copies: { files: [copy], issue: "" }, edits: { files: [edit], issue: "" } };
  let live = work, switchAtPrompt = false;
  const calls: string[] = [], prompts: string[] = [];
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { confirm(message: string) {
    prompts.push(message); if (switchAtPrompt) live = { ...work }; return true;
  } } });
  t.after(() => { if (old) Object.defineProperty(globalThis, "window", old); else Reflect.deleteProperty(globalThis, "window"); });
  const scope: Options = { work, cards: new Map(), blocked: false, titleOpen: false, activeEditor: () => false, pendingInput: () => false,
    beginCopyRead: () => assert.fail(), closeEditor: () => calls.push("closed"), setError: () => assert.fail(),
    shared: { read: () => live, preview: () => assert.fail(), reviewTemplate: () => assert.fail(), checkCopy: () => assert.fail(),
      abandonCopy: record => { assert.equal(record, copy); calls.push("abandon"); }, reviewEdit: () => assert.fail(), retryEdit: () => assert.fail(),
      discardEdit: record => { assert.equal(record, edit); calls.push("discard"); return true; } } };
  const view = GalleryRecoveryRecords(scope), html = renderToStaticMarkup(view);
  assert.match(html, /data-copy-id="copy-a"/); assert.match(html, /data-operation-id="edit-intent"/);
  assert.match(html, /图表标题：旧名 → 新名/);
  const click = (id: string) => {
    const fn = button(view, id); assert.ok(fn, id);
    fn({ detail: 1, currentTarget: { isConnected: true, disabled: false } } as MouseEvent<HTMLButtonElement>);
  };
  for (const [id, expected] of [["joined-chart-copy-dismiss-0", ["abandon"]], ["joined-chart-discard-unsaved-0", ["discard", "closed"]]] as const) {
    live = work; switchAtPrompt = true; calls.length = 0; click(id); assert.deepEqual(calls, []);
    live = work; switchAtPrompt = false; click(id); assert.deepEqual(calls, expected);
  }
  assert.equal(prompts.length, 4);
  assert.match(prompts[0], /副本 copy-a/); assert.match(prompts[2], /基准 v2/);
});
