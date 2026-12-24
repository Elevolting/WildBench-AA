import assert from "node:assert/strict";
import { test } from "node:test";
import { rankRelativeRows } from "../src/app/builder/studio/_ranking/studio-ranking-relative-row";
import { serializeRankingProject, type RankingDataset } from "../src/shared/ranking";

const data: RankingDataset={title:"合成榜",metric:"分数",source:"自建",sourceUrl:"#",sortDirection:"asc",
  models:[{rowId:"item-a",name:"同名",provider:"合成甲",score:0,cost:null,publicApi:null},
    {rowId:"item-b",name:"同名",provider:"合成乙",score:2,cost:0,publicApi:true,customColor:"#112288"}]};
test("relative model copy preserves values and the original row, with a different id",()=>{
  const rows=rankRelativeRows(data,{kind:"copy",anchor:"item-b",newId:"copy-b"});
  assert.deepEqual(rows.map(x=>x.rowId),["item-a","item-b","copy-b"]);
  assert.equal(rows[1],data.models[1]);
  assert.notEqual(rows[1],rows[2]);
  assert.deepEqual(rows[2],{...rows[1],rowId:"copy-b"});
  assert.equal(data.models.length,2);
  assert.equal(data.sortDirection,"asc");
});
test("insert requires an authored value; explicit zero can be inserted with no invented cost",()=>{
  const command={kind:"insert",side:"before",anchor:"item-b",newId:"added",name:"新合成",provider:"合成丙",score:""} as const;
  assert.throws(()=>rankRelativeRows(data,command),/有效分数/);
  const rows=rankRelativeRows(data,{...command,score:"0"});
  assert.deepEqual(rows.map(x=>x.rowId),["item-a","added","item-b"]);
  assert.equal(rows[1].score,0);
  assert.equal(rows[1].cost,null);
  assert.throws(()=>rankRelativeRows(data,{...command,anchor:"missing",score:"1"}),/原位置/);
  assert.throws(()=>rankRelativeRows(data,{...command,newId:"item-a",score:"1"}),/独立/);
});

test("one stable row can be hidden, moved or deleted without touching unrelated measurements", () => {
  const hidden=rankRelativeRows(data,{kind:"set-hidden",anchor:"item-b",hidden:true});
  assert.equal(hidden[0],data.models[0]);
  assert.equal(hidden[1].hidden,true);
  assert.equal(hidden[1].cost,0);
  assert.equal(data.models[1].hidden,undefined);
  const moved=rankRelativeRows(data,{kind:"move",anchor:"item-b",direction:-1});
  assert.deepEqual(moved,[data.models[1],data.models[0]]);
  assert.throws(()=>rankRelativeRows(data,{kind:"move",anchor:"item-a",direction:-1}),/边缘/);
  assert.deepEqual(rankRelativeRows(data,{kind:"delete",anchor:"item-b"}),[data.models[0]]);
  assert.throws(()=>rankRelativeRows({...data,models:[data.models[0]]},{kind:"delete",anchor:"item-a"}),/保留一行/);
});


test("manual-order JSON bytes are invariant to where the order flag was restored",()=>{
  const a: RankingDataset = { ...data, displayOrder: "manual" };
  const b: RankingDataset = { title:data.title, metric:data.metric, source:data.source, sourceUrl:data.sourceUrl,
    sortDirection:data.sortDirection, displayOrder:"manual", models:data.models };
  assert.equal(serializeRankingProject({dataset:a,customColors:{}}),serializeRankingProject({dataset:b,customColors:{}}));
});
