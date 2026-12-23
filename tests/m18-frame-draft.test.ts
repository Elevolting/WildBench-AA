import assert from "node:assert/strict";
import {test} from "node:test";
import {framePresets, parseFigureFrame, type FigureFrame} from "../src/shared/figure-frame";
import {updateFrameField, updateFramePlotSize, tightenFramePaper, updateFrameType, updateFrameColumn, updateFrameEmphasis, updateFrameDecoration} from "../src/app/builder/figure-frame-draft";

const base=():FigureFrame=>{ const frame: FigureFrame = {...structuredClone(framePresets[0].frame), ratio:"auto",
  aspectInkWidth:640, aspectPlotHeight:320, naturalPlotSize:true,
  rankColumns:[{key:"甲",alias:"原名",digits:0,showUnit:true},{key:"乙",width:88}],
  rowEmphasis:[{key:"甲",bold:true},{key:"乙",outline:true}],
  tableType:{value:{size:18,weight:700},title:{size:20}},
  tableDecoration:{rules:"both",weight:2,dash:"dashed",radius:4}}; assert.ok(parseFigureFrame(frame)); return frame; };

test("outer frame changes do not mutate authored source or unrelated layout controls",()=>{
  const frame=base(), bytes=JSON.stringify(frame);
  const fixed=updateFrameField(frame,"ratio","1:1");
  assert.equal(fixed.ratio,"1:1");assert.equal(fixed.tableOnly,undefined);assert.equal(fixed.naturalPlotSize,undefined);
  assert.equal(fixed.aspectInkWidth,640);assert.equal(fixed.aspectPlotHeight,320);
  const auto=updateFrameField(fixed,"ratio","auto");
  assert.equal(auto.aspectInkWidth,undefined);assert.equal(auto.aspectPlotHeight,undefined);
  const only: FigureFrame={...framePresets[0].frame,tableOnly:true};
  assert.ok(parseFigureFrame(only));
  const tint=updateFrameField(only,"rankTint",{mode:"off"});
  assert.equal(tint.tableOnly,true);assert.deepEqual(tint.rankTint,{mode:"off"});
  assert.equal(JSON.stringify(frame),bytes);
});

test("natural plot and tight paper remain distinct, preserve exact author dimensions including unset",()=>{
  const frame=base(), bytes=JSON.stringify(frame);
  const p=updateFramePlotSize(frame,{width:720,height:480});
  assert.equal(p.naturalPlotSize,true);assert.equal(p.aspectInkWidth,720);assert.equal(p.aspectPlotHeight,480);
  const q=updateFramePlotSize(p,{width:740});
  assert.equal(q.naturalPlotSize,undefined);assert.equal(q.aspectInkWidth,740);assert.equal(q.aspectPlotHeight,undefined);
  const tight=tightenFramePaper(p,{width:612});
  assert.equal(tight.ratio,"auto");assert.equal(tight.trimExtraPaper,true);assert.equal(tight.naturalPlotSize,undefined);
  assert.equal(tight.aspectInkWidth,612);assert.equal(tight.aspectPlotHeight,undefined);
  assert.equal(updateFramePlotSize(tight,{width:680,height:422}).naturalPlotSize,undefined);
  assert.equal(JSON.stringify(frame),bytes);
});

test("appearance edits retain digits=0, registered unit visibility and independent row identity",()=>{
  const frame=base(), bytes=JSON.stringify(frame);
  const column=updateFrameColumn(frame,"甲",{alias:"",showUnit:undefined});
  assert.deepEqual(column.rankColumns,[{key:"乙",width:88},{key:"甲",digits:0}]);
  assert.deepEqual(updateFrameColumn(column,"甲",{digits:undefined}).rankColumns,[{key:"乙",width:88}]);
  assert.deepEqual(updateFrameEmphasis(frame,"甲","bold",false).rowEmphasis,[{key:"乙",outline:true}]);
  assert.deepEqual(updateFrameEmphasis(frame,"乙","highlight",true).rowEmphasis,[{key:"甲",bold:true},{key:"乙",outline:true,highlight:true}]);
  assert.deepEqual(updateFrameType(frame,"value",{size:undefined}).tableType,{value:{weight:700},title:{size:20}});
  assert.deepEqual(updateFrameDecoration(frame,{rules:"none"}).tableDecoration,{rules:"none",radius:4});
  assert.equal(JSON.stringify(frame),bytes);
});
