import assert from "node:assert/strict";
import { test } from "node:test";
import { ordinaryStudioRequested, readTimelineStudioLink, readProtectedStudioLink } from "../src/app/builder/studio/studio-timeline-open-link";
test("timeline link is exact, never consumed as an ordinary startup, including malformed duplicates",()=>{
  const base="https://example.test/builder/studio?";
  for(const query of ["open=work-abc&protected=timeline","protected=timeline&open=work-abc&open=work-def","protected=timeline&protected=other&open=work-abc","protected=timeline","protected=timeline&open=bad%2Fid"]){
    const url=new URL(base+query);
    assert.equal(ordinaryStudioRequested(url),null);
    assert.equal(readTimelineStudioLink(url.searchParams).kind,query==="open=work-abc&protected=timeline"?"timeline":"invalid");
  }
  assert.equal(ordinaryStudioRequested(new URL(base+"open=ordinary")), "ordinary");
  assert.equal(ordinaryStudioRequested(new URL("https://example.test/builder/charts?open=ordinary")),null);
});

test("a linked private link shares the strict ordinary-startup guard without being a timeline",()=>{
  const url=new URL("https://example.test/builder/studio?open=work-a&protected=linked");
  assert.deepEqual(readProtectedStudioLink(url.searchParams),{kind:"linked",id:"work-a"});
  assert.equal(ordinaryStudioRequested(url),null);
  url.searchParams.append("protected","timeline");
  assert.equal(readProtectedStudioLink(url.searchParams).kind,"invalid");
  assert.equal(ordinaryStudioRequested(url),null);
});

test("calibration explicit link never falls through the ordinary Matrix reader",()=>{
  const url=new URL("https://example.test/builder/studio?open=calibration-a&protected=calibration");
  assert.deepEqual(readProtectedStudioLink(url.searchParams),{kind:"calibration",id:"calibration-a"});
  assert.equal(ordinaryStudioRequested(url),null);
  url.searchParams.append("open","other");
  assert.equal(readProtectedStudioLink(url.searchParams).kind,"invalid");
  assert.equal(ordinaryStudioRequested(url),null);
});

test("explicit paired link fails closed rather than entering ordinary Studio",()=>{
 const url=new URL("https://example.test/builder/studio?open=pair-a&protected=paired");
 assert.deepEqual(readProtectedStudioLink(url.searchParams),{kind:"paired",id:"pair-a"});
 assert.equal(ordinaryStudioRequested(url),null);
 url.searchParams.append("protected","linked");
 assert.equal(readProtectedStudioLink(url.searchParams).kind,"invalid");
 assert.equal(ordinaryStudioRequested(url),null);
});

test("explicit quarter link never opens ordinary matrix path",()=>{const url=new URL("https://example.test/builder/studio?open=quarter-a&protected=quarter");assert.deepEqual(readProtectedStudioLink(url.searchParams),{kind:"quarter",id:"quarter-a"});assert.equal(ordinaryStudioRequested(url),null);});

test("benchmark and unknown protected link never fall into ordinary startup",()=>{const url=new URL("https://example.test/builder/studio?open=edition-a&protected=benchmark-editions");assert.deepEqual(readProtectedStudioLink(url.searchParams),{kind:"benchmark-editions",id:"edition-a"});assert.equal(ordinaryStudioRequested(url),null);url.searchParams.set("protected","future-unknown");assert.equal(readProtectedStudioLink(url.searchParams).kind,"invalid");assert.equal(ordinaryStudioRequested(url),null);});
