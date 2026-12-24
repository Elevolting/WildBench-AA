import assert from "node:assert/strict";
import { test } from "node:test";
import { readDataset, type RankedModel } from "../src/shared/ranking";
import { readBenchmarkParticipant } from "../src/shared/benchmark-participant";
import { phoneParticipantLabels } from "../src/app/builder/studio/_ranking/phone-participant-labels";
import { previewPhoneSquareRanking } from "../src/app/builder/studio/_ranking/ranking-phone-square-png";

function row(rowId: string, entrant: string, score: number, effort: string, reverse = false, mode = "sequence"): RankedModel {
  const member = (name: string, role: string) => ({ kind: "model", catalogId: "PRIVATE-ID-" + name, name,
    provider: "PRIVATE-ORG", role, version: "v1", effort, serviceTier: null, endpoint: "PRIVATE-END-" + entrant, configuration: "PRIVATE-CONFIG" });
  const members = [member("甲", "生成"), member("乙", "复核")];
  return readDataset(JSON.stringify({ title: "榜", metric: "质量", source: "合成", sourceUrl: "#", models: [{
    name: "同名", provider: "合成", rowId, score, cost: null, publicApi: null,
    participant: readBenchmarkParticipant({ schema: 1, id: entrant, displayName: "同名", mode, members: reverse ? members.reverse() : members }),
  }] })).models[0];
}

test("phone image: readable order/effort and full-roster tags do not expose private recipe or hidden rows", () => {
  const first = row("source-1", "entrant-1", 15, "high");
  const second = row("source-2", "entrant-2", 0, "high");
  const repeat = row("source-3", "entrant-2", 2, "high");
  const reverse = row("source-4", "entrant-3", 1, "max", true, "parallel");
  const unsafe = row("hidden-unsafe", "different", 937, "low");
  unsafe.participant!.members[0].role = "https://private.invalid/token";
  const all = [first, second, repeat, reverse, unsafe];
  const labels = phoneParticipantLabels(all, [second, repeat, reverse]);
  assert.deepEqual([...labels.keys()], ["source-2", "source-3", "source-4"]);
  assert.match(labels.get("source-2")!, /顺序协作：模型 甲 · 生成 · 版本 v1 · 档位 high → 模型 乙 .*同名方案 2 · 观测 1$/);
  assert.match(labels.get("source-3")!, /同名方案 2 · 观测 2$/);
  assert.match(labels.get("source-4")!, /并行协作：模型 乙 · 复核 .*档位 max ＋ 模型 甲 · 生成/);
  assert.equal(phoneParticipantLabels([...all].reverse(), [second]).get("source-2"), labels.get("source-2"));
  assert.doesNotMatch([...labels.values()].join(" "), /PRIVATE|entrant-|source-|https:|937/);
  assert.throws(() => phoneParticipantLabels(all, [unsafe]), /未生成手机图/);
  assert.throws(() => phoneParticipantLabels(all, [row("missing", "other", 0, "high")]), /重新打开/);
});

test("the real square layout sends full wrapped captions and exact zero to the canvas, legacy rows unchanged", async t => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "document"), painted: [string, number][]=[], loaded: string[]=[];
  t.after(() => { if (before) Object.defineProperty(globalThis, "document", before); else Reflect.deleteProperty(globalThis, "document"); });
  const ctx = { scale() {}, fillRect() {}, fillText(s:string,x:number){ painted.push([s,x]); },
    measureText(s:string){return {width: Array.from(s).reduce((n,c)=>n+(c.charCodeAt(0)>127?13:7),0)};} };
  Object.defineProperty(globalThis, "document", { configurable: true, value: { documentElement:{dataset:{pngQuality:"2"}},
    fonts:{load(_f:string,s:string){loaded.push(s);return Promise.resolve([]);}},
    createElement(tag:string){assert.equal(tag,"canvas");return {getContext(){return ctx;},toBlob(done:(blob:Blob)=>void){done(new Blob(["fixture"]));}};} } });
  const input = (models:RankedModel[])=>({models,title:"榜",caption:"",order:"高优",direction:"desc" as const,watermark:false,format:String});
  const left=row("r-green","local-a",2.125,"high"), right=row("r-blue","local-b",0,"max",true);
  const first=await previewPhoneSquareRanking(input([left,right]));
  assert.equal(first.pages,1);const texts=painted.filter(pair=>pair[1]===52).map(([s])=>s).join(" ");
  assert.match(texts,/甲 .*生成 .*high.*→.*乙.*复核/);assert.match(texts,/乙 .*复核 .*max.*→.*甲.*生成/);
  assert.deepEqual(painted.filter(pair=>pair[1]===374).map(([s])=>s),["2.125","0"]);
  assert.doesNotMatch(painted.map(([s])=>s).concat(loaded).join(" "),/PRIVATE|local-[ab]|r-green|r-blue/);
  painted.length=0;
  const pure=[left,right].map(source=>{const row={...source};delete row.participant;return row;});
  await previewPhoneSquareRanking(input(pure));
  assert.deepEqual(painted.filter(pair=>pair[1]===52).map(([s])=>s),["同名 · 合成 · 配置 97B082","同名 · 合成 · 配置 5B2924"]);
});
