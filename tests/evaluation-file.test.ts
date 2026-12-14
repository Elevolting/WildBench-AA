import { test } from "node:test";
import assert from "node:assert/strict";
import { readEvaluationFile } from "../src/app/builder/studio/evaluation-file";

const csv = "id,score,ms,origin\r\nExample,0,120,测量";
const active = () => true;

test("evaluation preflight accepts UTF-8 BOM, refuses malformed text, and checks bytes before allocating", async () => {
  const table = await readEvaluationFile(new File(["\uFEFF", csv], "測量.CSV"), active);
  assert.deepEqual(table?.headings, ["id", "score", "ms", "origin"]);
  assert.equal(table?.rows[0].cells[3], "测量");
  const json = await readEvaluationFile(new File(['\uFEFF[{"id":"A","score":0}]'], "Test.JsOn"), active);
  assert.deepEqual(json?.rows[0].cells, ["A", 0]);
  await assert.rejects(readEvaluationFile(new File([new Uint8Array([0xff])], "invalid.csv"), active), /UTF-8/);
  await assert.rejects(readEvaluationFile(new File([csv], "invalid.csv.exe"), active), /请选择/);
  let reads = 0;
  const file = { name: "large.csv", size: 1024 * 1024 + 1, arrayBuffer: async () => { reads++; return new ArrayBuffer(0); } };
  await assert.rejects(readEvaluationFile(file, active), /1 MiB/);
  assert.equal(reads, 0);
});

test("stale evaluation file after another selection, cancellation or switched library cannot become a preview", async () => {
  let current = true;
  const file = { name: "late.csv", size: 1, arrayBuffer: async () => {
    current = false;
    return new Uint8Array([0xff]).buffer;
  } };
  assert.equal(await readEvaluationFile(file, () => current), undefined);
  assert.equal(await readEvaluationFile(file, () => false), undefined);
  await assert.rejects(readEvaluationFile({ ...file, size: 10 }, active), /文件大小有变化/);
});
