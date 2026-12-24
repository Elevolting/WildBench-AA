import assert from "node:assert/strict";
import {test} from "node:test";
import type { WorkSummary } from "../src/shared/work-library";
import { centerPrivateActions, privateOpenChallenge, matchesPrivateOpenChallenge } from "../src/app/builder/studio/center-private-open-challenge";
import { StudioPrivateMatrixSelection } from "../src/app/builder/studio/_matrix/studio-interval-work";
const row:WorkSummary={id:"a",kind:"chart",version:2,title:"合成",updatedAt:"2026-12-22T00:00:00Z",count:2,lastOpened:null,trashed:false};
test("a refused private version has only its own challenge, never a passive or cross-selection open",()=>{
  const denied=new Error("请求未完成：PRIVATE_INTERVAL_CHART_REQUIRED");
  const failed=new Error("请求未完成：PRIVATE_TIMELINE_WORK_REQUIRED");
  const lib="synth";
  assert.equal(privateOpenChallenge(failed,row,lib),undefined);
  assert.equal(privateOpenChallenge(denied,{...row,trashed:true},lib),undefined);
  const c=privateOpenChallenge(denied,row,lib);
  assert.equal(matchesPrivateOpenChallenge(c,row,lib,false,"interval-chart"),true);
  assert.equal(matchesPrivateOpenChallenge(c,{...row,id:"b"},lib,false,"interval-chart"),false);
  assert.equal(matchesPrivateOpenChallenge(c,{...row,version:3},lib,false,"interval-chart"),false);
  assert.equal(matchesPrivateOpenChallenge(c,row,"other",false,"interval-chart"),false);
  assert.equal(matchesPrivateOpenChallenge(c,row,lib,true,"interval-chart"),false);
  assert.equal(matchesPrivateOpenChallenge(c,row,lib,false,"timeline"),false);
  const matrix:WorkSummary={...row,kind:"matrix"};
  const t=privateOpenChallenge(failed,matrix,lib);
  assert.equal(matchesPrivateOpenChallenge(t,matrix,lib,false,"timeline"),true);
  assert.equal(matchesPrivateOpenChallenge(t,matrix,lib,false,"interval-chart"),false);
});

test("linked and calibration remain distinct private challenges on active matrix rows",()=>{
  const matrix:WorkSummary={...row,kind:"matrix"};
  for(const [code,kind] of [["PRIVATE_LINKED_WORK_REQUIRED","linked"],["PRIVATE_CALIBRATION_WORK_REQUIRED","calibration"],["PRIVATE_PAIRED_WORK_REQUIRED","paired"],["PRIVATE_QUARTER_WORK_REQUIRED","quarter"],["PRIVATE_RAW_METRIC_WORK_REQUIRED","raw-metric"],["PRIVATE_BENCHMARK_EDITION_WORK_REQUIRED","benchmark-editions"],["PRIVATE_PERSONALITY_WORK_REQUIRED","personality"]] as const){
    const c=privateOpenChallenge(new Error("请求未完成："+code),matrix,"synth");
    const studio = new StudioPrivateMatrixSelection(matrix.id, code);
    assert.deepEqual(privateOpenChallenge(studio, matrix, "synth"), c);
    assert.equal(privateOpenChallenge(studio, { ...matrix, id: "other" }, "synth"), undefined);
    assert.equal(centerPrivateActions[kind].id, "center-open-studio-" + kind);
    assert.equal(matchesPrivateOpenChallenge(c,matrix,"synth",false,kind),true);
    assert.equal(matchesPrivateOpenChallenge(c,matrix,"synth",false,"timeline"),false);
    assert.equal(matchesPrivateOpenChallenge(c,{...matrix,version:3},"synth",false,kind),false);
  }
});

test("native linked challenge cannot be mistaken for interval or matrix",()=>{
 const c=privateOpenChallenge(new Error("请求未完成：PRIVATE_LINKED_CHART_REQUIRED"),row,"synth");
 assert.equal(matchesPrivateOpenChallenge(c,row,"synth",false,"linked-chart"),true);
 assert.equal(matchesPrivateOpenChallenge(c,row,"synth",false,"interval-chart"),false);
 assert.equal(matchesPrivateOpenChallenge(c,{...row,kind:"matrix"},"synth",false,"linked-chart"),false);
});

test("native paired challenge is distinct from linked and matrix mode",()=>{const c=privateOpenChallenge(new Error("请求未完成：PRIVATE_PAIRED_CHART_REQUIRED"),row,"synth");assert.equal(matchesPrivateOpenChallenge(c,row,"synth",false,"paired-chart"),true);assert.equal(matchesPrivateOpenChallenge(c,row,"synth",false,"linked-chart"),false);assert.equal(matchesPrivateOpenChallenge(c,{...row,kind:"matrix"},"synth",false,"paired"),false);});
