import test from "node:test";
import assert from "node:assert/strict";
import {guardNativePrint} from "../src/app/builder/chart-library/native-print-guard";
function fixture(){
  const win=new EventTarget(),media=Object.assign(new EventTarget(),{matches:false});
  const sheet={media:"",textContent:"",remove(){++removed;}};let added=0,removed=0,prints=0;
  const popup=Object.assign(win,{document:{createElement:()=>sheet,head:{append:()=>{++added;}}},matchMedia:()=>media,print:()=>{++prints;}});
  const ready=guardNativePrint(popup as unknown as Window);
  return {ready,win,media,sheet,counts:()=>[added,removed,prints]};
}
test("pending hides every direct body child (one SVG or many sheet sections), in print only",()=>{
  const f=fixture();assert.equal(f.sheet.media,"print");
  assert.match(f.sheet.textContent,/html body > \*\s*\{display:none!important;/);
  assert.match(f.sheet.textContent,/html body::before.*请取消此次打印/);
  assert.deepEqual(f.counts(),[1,0,0]);f.ready();f.ready();assert.deepEqual(f.counts(),[1,1,0]);
});
test("early system print keeps notification even if SVG finishes meanwhile; the NEXT print has unmodified art",()=>{
  const f=fixture();f.win.dispatchEvent(new Event("beforeprint"));f.ready();assert.deepEqual(f.counts(),[1,0,0]);
  f.win.dispatchEvent(new Event("afterprint"));f.win.dispatchEvent(new Event("beforeprint"));assert.deepEqual(f.counts(),[1,1,0]);
});
test("print media still active after afterprint: remove only on actual media exit",()=>{
  const f=fixture();f.media.matches=true;f.win.dispatchEvent(new Event("beforeprint"));f.ready();f.win.dispatchEvent(new Event("afterprint"));
  assert.deepEqual(f.counts(),[1,0,0]);f.media.matches=false;
  f.media.dispatchEvent(Object.assign(new Event("change"),{matches:false}));assert.deepEqual(f.counts(),[1,1,0]);
});
