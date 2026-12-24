import {test} from "node:test";
import assert from "node:assert/strict";
import {PngRasterLimitError, pngRasterLimit} from "../src/app/builder/chart-library/png-aspect";

test("oversize recovery is accurate for the current original ratio and smallest resolution",()=>{
  const pixels={width:592,height:75470},limit=pngRasterLimit(pixels)!;
  const e=new PngRasterLimitError(2,pixels,limit,false,null,true);
  assert.ok(e instanceof Error);
  assert.match(e.message,/592 × 75470/);
  assert.match(e.message,/当前已经使用原始比例/);
  assert.doesNotMatch(e.message,/改用原始比例|先将 PNG 导出分辨率改为标准 2×/);
  assert.match(e.message,/原作.*明细/);
  assert.match(e.message,/分页数据版.*作品 JSON/);
});
test("higher resolution and custom unframed aspect get actionable options; authored paper still wins",()=>{
  const px={width:13000,height:18000},limit=pngRasterLimit(px)!;
  const custom=new PngRasterLimitError(4,px,limit,false,{width:1,height:1},false);
  assert.match(custom.message,/标准 2×/);assert.match(custom.message,/改用原始比例/);
  assert.doesNotMatch(custom.message,/分页数据版/);
  const framed=new PngRasterLimitError(3,px,limit,true,{width:1,height:1},true);
  assert.match(framed.message,/外框与画布/);assert.match(framed.message,/分页数据版/);
  assert.doesNotMatch(framed.message,/改用原始比例/);
});
