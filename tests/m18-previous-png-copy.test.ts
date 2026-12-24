import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyPreviousCopies as empty, previousCopyNotices, trackCopyDelivery } from "../src/app/builder/previous-png-copy";

test("same-view outcome stays with its own button; cancellation before bytes has no previous-item receipt",()=>{
  const s=previousCopyNotices();let emissions=0;const off=s.subscribe(()=>emissions++);
  for(const r of ["accepted","refused","unknown"] as const){const a=trackCopyDelivery(s,()=>true);a.observed(r);a.finish();}
  const a=trackCopyDelivery(s,()=>false);a.finish();a.observed("accepted");a.finish();
  assert.equal(s.snapshot(),empty);off();assert.equal(emissions,0);
});
test("A→B→A is not the same attempt; outcomes aggregate once, no stale dismissal or overwrite",()=>{
  const s=previousCopyNotices(),a=Symbol(),b=Symbol();let owner:symbol|undefined=a;
  const old=trackCopyDelivery(s,()=>owner===a),next=trackCopyDelivery(s,()=>owner===b);
  old.observed("unknown");owner=b;next.observed("accepted");next.finish();assert.equal(s.snapshot(),empty);
  owner=Symbol();old.finish();const prior=s.snapshot();old.observed("accepted");old.finish();assert.deepEqual(prior,{accepted:0,unknown:1,refused:0});
  const t={};s.previous(t,"refused");s.dismiss(prior);assert.deepEqual(s.snapshot(),{accepted:0,unknown:1,refused:1});
  s.dismiss(s.snapshot());s.previous(t,"accepted");assert.equal(s.snapshot(),empty);
});
test("after a library switch never put a former success on the new card or into a new layout",()=>{
  const builder=previousCopyNotices(),freshLayout=previousCopyNotices();let same=true;
  const old=trackCopyDelivery(builder,()=>same);old.observed("accepted");same=false;old.finish();
  assert.deepEqual(builder.snapshot(),{accepted:1,unknown:0,refused:0});assert.equal(freshLayout.snapshot(),empty);
});
