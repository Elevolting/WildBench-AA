import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FrameTableAppearanceFields } from "../src/app/builder/frame-table-appearance-fields";
import { figureTablePreset } from "../src/shared/figure-frame";

type Props = ComponentProps<typeof FrameTableAppearanceFields>;
const noEdit = () => { throw new Error("render must never edit"); };
const base: Props = { id: "proof", draft: {}, tableText: {}, typeText: {}, changeDensity: noEdit,
  editTableNumber: noEdit, resetTableNumber: noEdit, editTypeSize: noEdit, changeType: noEdit, decorateTable: noEdit };
const html = (changes: Partial<Props> = {}) => renderToStaticMarkup(<FrameTableAppearanceFields {...base} {...changes} />);

test("an unframed old table still has exactly the three fieldsets and no fabricated explicit density", () => {
  const s = html();
  assert.deepEqual([...s.matchAll(/<legend>([^<]+)<\/legend>/g)].map(x => x[1]), ["数值表排版","表格文字样式","表格线与底色"]);
  assert.ok(s.startsWith("<fieldset") && s.endsWith("</fieldset>"));
  assert.match(s, /id="proof-table-density"[^>]+aria-controls="proof-table-density-list"[^>]+data-value=""/);
  for (const name of ["数据行最小高度", "格线粗细", "格线线型", "分组底色"]) assert.ok(!s.includes('aria-label="' + name + '"'));
});
test("gallery and native matrix keep their own accessible controls and invalid partial drafts stay visible", () => {
  const props: Partial<Props> = { draft:{table:figureTablePreset("compact"),tableDecoration:{rules:"both",weight:2,dash:"dashed",groupFill:"#694795"},tableType:{value:{size:20,weight:700}}},
    tableText:{rowHeight:""},typeText:{value:"43"} };
  for (const nativeMatrixTable of [false,true]) {
    const s = html({...props,nativeMatrixTable});
    for (const label of ["格间距","排名与分数间距","名次字号","名次字重"]) assert.equal(s.includes('aria-label="' + label + '"'),!nativeMatrixTable);
    for (const label of ["格线粗细","格线线型","分组底色","数据行最小高度复位"]) assert.ok(s.includes('aria-label="' + label + '"'));
    assert.match(s, /aria-label="数据行最小高度"[^>]+value=""/);
    assert.match(s, /aria-label="数值字号"[^>]+aria-invalid="true"[^>]+value="43"/);
    assert.match(s, /字号须为 10 到 42 的整数/);
  }
});

// Exercise the real controlled field wiring, not DOM delivery or ChoiceSelect keyboard behavior.
type ElementProps = Record<string, unknown> & { children?: unknown; onClick?: () => void; onChange?: (input: unknown) => void };
function nodes(node: unknown): ElementProps[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!isValidElement<ElementProps>(node)) return [];
  return [node.props,...nodes(node.props.children)];
}
test("edits are forwarded once with the exact raw field, role or decoration; no draft data mutated", () => {
  const collected: unknown[] = [];
  const draft = {table:figureTablePreset("aa"),tableDecoration:{rules:"both" as const}};
  const bytes = JSON.stringify(draft);
  const controls = nodes(FrameTableAppearanceFields({...base,draft,
    changeDensity: v => collected.push(["density",v]),editTableNumber:(k,v)=>collected.push(["number",k,v]),
    resetTableNumber:k=>collected.push(["reset",k]),editTypeSize:(r,v)=>collected.push(["size",r,v]),
    changeType:(r,p)=>collected.push(["type",r,p]),decorateTable:p=>collected.push(["decoration",p])}));
  const at = (label:string) => { const matches=controls.filter(p=>p["aria-label"]===label); assert.equal(matches.length,1,label); return matches[0]; };
  at("表格密度").onChange!(""); at("数据行最小高度").onChange!({currentTarget:{value:""}}); at("数据行最小高度复位").onClick!();
  at("数值字号").onChange!({currentTarget:{value:"43"}}); at("表头字重").onChange!("700"); at("格线方向").onChange!("none");
  at("单元格圆角").onChange!("0");
  assert.deepEqual(collected,[["density",""],["number","rowHeight",""],["reset","rowHeight"],["size","value","43"],
    ["type","header",{weight:700}],["decoration",{rules:"none"}],["decoration",{radius:0}]]);
  assert.equal(JSON.stringify(draft),bytes);
});
