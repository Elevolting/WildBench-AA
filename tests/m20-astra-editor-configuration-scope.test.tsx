import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ModelLabelEditor } from "../src/app/builder/model-label-editor";
import { useModelLabelDrafts } from "../src/app/builder/_leaderboards/model-label-drafts";
import { currentExample } from "../src/shared/catalog/ranking-snapshot-data";

function Form({ name, onCommit }: { name: string; onCommit: (value: string) => void }) {
  const drafts = useModelLabelDrafts("synthetic-board");
  return <ModelLabelEditor field={drafts.field("stable-1", name)} rowNumber={1}
    nameTestId="editor-name" effortTestId="editor-settings" onCommit={onCommit} />;
}

test("the single-row configuration editor describes the choices it offers without rewriting stored spellings", () => {
  const row = currentExample.models.find(m => m.name === "GPT-6.3 Astra (persistent)")!;
  const original = JSON.stringify(row);
  let commits = 0;
  const render = (name: string) => renderToStaticMarkup(<Form name={name} onCommit={() => { commits++; }} />);
  for (const name of [row.name, "gpt-6.3-astra · 档位：persistent", "GPT-6.3 Astra (max)", "Astra 6.3"]) {
    const html = render(name), label = "第 1 行推理档位或运行模式";
    assert.ok(html.includes('role="dialog" aria-label="' + label + '"'));
    if (name === "Astra 6.3") {
      assert.ok(html.includes("+ 档位/模式")); assert.ok(!html.includes("editor-settings-clear"));
    } else {
      assert.ok(html.includes('aria-label="清除' + label + '"'));
      assert.ok(html.includes('aria-label="' + label + '，当前 ' + (name.includes("(max)") ? "max" : "persistent") + '"'));
    }
    assert.match(html, /data-testid="editor-name"/); assert.match(html, /data-testid="editor-settings"/);
  }
  for (const name of ["GPT-6.2 Astra (max)", "GPT-6.3 Astra Pro (low)", "作者自定 · 档位：persistent"]) {
    const html = render(name); assert.match(html, /role="dialog" aria-label="第 1 行思考档位"/);
    assert.doesNotMatch(html, /推理档位或运行模式/);
  }
  assert.equal(commits, 0); assert.equal(JSON.stringify(row), original);
});
