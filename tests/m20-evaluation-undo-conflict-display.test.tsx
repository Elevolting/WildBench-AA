import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Cells } from "../src/app/builder/studio/evaluation-batch-panel";
import type { EvaluationCell } from "../src/shared/evaluation-batch";

// Exact cells from a real R40 post-fix synthetic ledger: a new typed identity
// prevents restoring the old ordinary score; the other row can be undone.
const undo:EvaluationCell[]=[
  {
    "rowId": "zero",
    "line": 1,
    "endpoint": "A",
    "effort": "low",
    "source": "synthetic-source-zero",
    "field": "score",
    "before": {
      "state": "measured",
      "value": 0
    },
    "incoming": {
      "state": "measured",
      "value": 82
    },
    "accepted": false,
    "projected": false,
    "reason": "conflict"
  },
  {
    "rowId": "manual",
    "line": 2,
    "endpoint": "A",
    "effort": "max",
    "source": "synthetic-source-manual",
    "field": "score",
    "before": {
      "state": "measured",
      "value": 85
    },
    "incoming": {
      "state": "measured",
      "value": 82
    },
    "accepted": true,
    "projected": true,
    "reason": "reverted"
  }
];
const imported:EvaluationCell[]=[
  {
    "rowId": "zero",
    "line": 1,
    "endpoint": "A",
    "effort": "low",
    "source": "synthetic-source-zero",
    "field": "score",
    "before": {
      "state": "measured",
      "value": 82
    },
    "incoming": {
      "state": "measured",
      "value": 0
    },
    "accepted": true,
    "projected": true,
    "reason": "applied"
  },
  {
    "rowId": "zero",
    "line": 1,
    "endpoint": "A",
    "effort": "low",
    "source": "synthetic-source-zero",
    "field": "latencyMs",
    "before": null,
    "incoming": {
      "state": "missing"
    },
    "accepted": false,
    "projected": false,
    "original": {
      "state": "missing"
    },
    "reason": "keep"
  },
  {
    "rowId": "manual",
    "line": 2,
    "endpoint": "A",
    "effort": "max",
    "source": "synthetic-source-manual",
    "field": "score",
    "before": {
      "state": "measured",
      "value": 82
    },
    "incoming": {
      "state": "measured",
      "value": 85
    },
    "accepted": true,
    "projected": true,
    "reason": "applied"
  },
  {
    "rowId": "manual",
    "line": 2,
    "endpoint": "A",
    "effort": "max",
    "source": "synthetic-source-manual",
    "field": "latencyMs",
    "before": null,
    "incoming": {
      "state": "missing"
    },
    "accepted": false,
    "projected": false,
    "original": {
      "state": "missing"
    },
    "reason": "keep"
  }
];
const row=(html:string,id:string,field="score")=>{
  const open=html.indexOf('data-row-id="'+id+'" data-field="'+field+'"');
  assert.ok(open>=0);return html.slice(open,html.indexOf("</tr>",open));
};

test("reversal conflict explicitly displays an unapplied restoration target without attributing it to a hand edit",()=>{
  const raw=JSON.stringify(undo),html=renderToStaticMarkup(<Cells cells={undo} reversal />);
  assert.match(html,/核对记录 \/ 还原目标/);
  const skipped=row(html,"zero"),accepted=row(html,"manual");
  assert.match(skipped,/data-accepted="false"/);
  assert.match(skipped,/跳过 · 后续值、身份或测量记录变化／缺失/);
  assert.match(skipped,/核对记录：0/);
  assert.match(skipped,/拟还原值：82（未应用）/);
  assert.doesNotMatch(skipped,/0 → 82|保留手改/);
  assert.match(accepted,/data-accepted="true"/);assert.match(accepted,/接受 · 撤去批次/);assert.match(accepted,/85 → 82/);
  assert.doesNotMatch(accepted,/未应用/);
  assert.equal(JSON.stringify(undo),raw);
});

test("ordinary import decision text, values and zero-versus-missing remain unchanged",()=>{
  const conflict={...imported[0],accepted:false,projected:false,reason:"conflict" as const};
  const cells=[conflict,...imported.slice(1)];
  const html=renderToStaticMarkup(<Cells cells={cells} latencyUnit="s" />);
  assert.match(html,/原值 → 此次值/);
  assert.match(row(html,"zero"),/跳过 · 保留手改/);
  assert.match(row(html,"zero"),/82 → 0/);
  assert.match(row(html,"zero","latencyMs"),/无记录 → 缺测/);
  assert.doesNotMatch(html,/拟还原值|后续值、身份|未应用/);
});
