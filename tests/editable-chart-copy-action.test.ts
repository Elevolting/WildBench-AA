import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createEditableCopy, LegacyEditableCopy, type LegacyEditableCopyConfirmation } from "../src/app/builder/chart-library/create-editable-copy";
import { readMatrixFile, prepareMatrixWrite } from "../src/shared/matrix-document";
import { normalizeDocument, type Item } from "../src/shared/work-items";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import type { WorkSummary } from "../src/shared/work-library";

function fixture() {
  const source: Item = {
    id: "chart-original", version: 4, body: { id: "chart-original", kind: "chart", document: JSON.stringify({
      kind: "column", title: "同名模型", description: "测试", source: "合成", referenceUrl: "#",
      measures: [{ label: "分数", format: "number", better: "higher", scale: "linear", reversed: false }],
      rows: [{ name: "同名", provider: "OpenAI", group: "OpenAI", values: [0] },
        { name: "同名", provider: "OpenAI", group: "OpenAI", values: [null] }],
    }) },
  };
  const items = new Map([[source.id, source]]);
  const state = { library: "isolated", writes: 0, loseAck: false, active: true };
  function summaries(): WorkSummary[] {
    return [...items.values()].map(i => ({
      id: i.id, version: i.version, kind: i.body.kind, count: 0, title: "fixture",
      trashed: false, updatedAt: "2026-12-17", lastOpened: null,
    }));
  }
  const transport: NonNullable<Parameters<typeof createEditableCopy>[2]> = {
    library: () => state.library,
    list: async () => summaries(),
    read: async id => {
      const item = items.get(id);
      if (!item) throw new Error("missing");
      return item;
    },
    save: async (item, document) => {
      assert.equal(item.version, 0);
      assert.equal(item.body.kind, "matrix");
      assert(!items.has(item.id));
      state.writes++;
      const saved = { ...item, version: 1, body: { ...item.body, document } };
      items.set(item.id, saved);
      if (state.loseAck) throw new Error("lost after commit");
      return saved;
    },
    digest: async raw => raw === null ? null : createHash("sha256").update(raw).digest("hex"),
  };
  const action = () => createEditableCopy({ library: "isolated", item: source, selection: [1, 0] }, () => state.active, transport);
  return { state, items, source, action, transport };
}

test("lost receipt claims the exact new matrix once; repeating never touches origin or an edited copy", async () => {
  const { state, items, source, action } = fixture();
  state.loseAck = true;
  const input = JSON.stringify(source);
  const created = await action();
  assert.deepEqual(await action(), created);
  assert.equal(state.writes, 1);
  assert.equal(JSON.stringify(items.get(source.id)), input);
  const saved = items.get(created.id)!;
  const draft = readMatrixFile(saved.body.document);
  assert.deepEqual(draft.spec.rows.map(row => row.values), [[null], [0]]);
  assert.deepEqual(draft.rowIds?.map(id => id.replace(/[a-f0-9]{64}/, "namespace")), ["row-namespace-2", "row-namespace-1"]);
  items.set(created.id, { ...saved, version: 2 });
  await assert.rejects(action(), /不再是初始版本/);
  assert.equal(state.writes, 1);
  assert.equal(items.get(created.id)?.version, 2);
});

test("a changed source or switched library aborts before creating any work", async () => {
  const { state, items, source, action } = fixture();
  state.library = "another-isolated";
  await assert.rejects(action(), /已变更/);
  state.library = "isolated";
  items.set(source.id, { ...source, version: 5 });
  await assert.rejects(action(), /已变更/);
  assert.equal(state.writes, 0);
  assert.equal(items.size, 1);
});

test("line snapshots reject metadata loss only at the selected instant, before any copy write", async () => {
  for (const [extra, omitted] of [
    [{ samples: 0 }, "样本数"],
    [{ order: 0 }, "观测顺序"],
    [{ samples: 7, order: -1 }, "样本数、观测顺序"],
  ] as const) {
    const { source, state, items, transport } = fixture();
    const axis = { format: "number", label: "原测量", scale: "linear", reversed: false, better: "lower" };
    const p = { name: "同名", provider: "合成", series: "甲" };
    source.body.document = JSON.stringify({
      kind: "line", title: "合成折线", description: "作者原话", source: "合成出处", referenceUrl: "#",
      x: { ...axis, format: "date", label: "日期" }, y: { ...axis, unit: "ms" },
      points: [{ ...p, x: 0, y: 0 }, { ...p, x: 1, y: 5, ...extra }, { ...p, series: "乙", x: 1, y: 9 }],
    });
    const original = JSON.stringify(source);
    const copy = (at: number) => createEditableCopy({ library: "isolated", item: source, at }, () => true, transport);
    await assert.rejects(() => copy(1), { name: "TypeError", message:
      `所选时刻的来源记录 2 含${omitted}，仅复制纵轴数值会遗漏这些字段。未创建副本。` });
    assert.equal(state.writes, 0);
    assert.equal(items.size, 1);
    const saved = await copy(0);
    const draft = readMatrixFile(items.get(saved.id)!.body.document);
    assert.deepEqual(draft.spec.rows.map(row => [row.group, ...row.values]), [["甲", 0], ["乙", null]]);
    assert.equal(draft.spec.measures.length, 1);
    assert.equal(state.writes, 1);
    assert.equal(JSON.stringify(items.get(source.id)), original);
  }
});

test("clean coordinates default to zero weights; a known legacy target needs explicit separate-copy confirmation", async()=>{
  const {source,state,items,transport}=fixture();
  source.body.document=JSON.stringify({kind:"scatter",title:"合成原始坐标",description:"作者",source:"合成",referenceUrl:"#",
    x:{label:"费用",unit:"USD/task",format:"number",scale:"linear",better:"lower",reversed:false},
    y:{label:"时延",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:true},
    points:[{name:"甲",provider:"合成",series:"A",x:0,y:7},{name:"乙",provider:"合成",series:"B",x:2,y:1}]});
  const sha=(value:string)=>createHash("sha256").update(value).digest("hex");
  const spec=readChartSpec(source.body.document);
  const namespace=sha(JSON.stringify(["gallery-matrix-axes-v1","isolated",source.id,source.version,null]));
  const {draft}=editableChartCopy(spec,undefined,(axis,index)=>axis+"-"+namespace+"-"+(index+1));
  assert.deepEqual(draft.weights,[0,0]);
  const old=normalizeDocument("matrix",prepareMatrixWrite({...draft,weights:[50,50]}).raw);
  const oldId="work-"+sha(JSON.stringify(["gallery-copy-matrix-v1","isolated",source.id,source.version,old]));
  const legacy:Item={id:oldId,version:2,body:{id:oldId,kind:"matrix",document:old}};
  items.set(oldId,legacy);
  const input={library:"isolated",item:source};
  let confirm:LegacyEditableCopyConfirmation|undefined;
  await assert.rejects(()=>createEditableCopy(input,()=>true,transport),error=>{
    if(error instanceof LegacyEditableCopy){confirm=error.confirmation;return true;}
    return false;
  });
  assert.equal(state.writes,0);assert.equal(confirm?.legacyId,oldId);
  await assert.rejects(()=>createEditableCopy({...input,confirmLegacyCopy:{legacyId:oldId,correctedId:"wrong"}},()=>true,transport),LegacyEditableCopy);
  assert.equal(state.writes,0);
  const made=await createEditableCopy({...input,confirmLegacyCopy:confirm},()=>true,transport);
  assert.notEqual(made.id,oldId);assert.equal(state.writes,1);
  assert.deepEqual(readMatrixFile(items.get(made.id)!.body.document).weights,[0,0]);
  assert.deepEqual(items.get(oldId),legacy);
  assert.deepEqual(await createEditableCopy(input,()=>true,transport),made);assert.equal(state.writes,1);
});
