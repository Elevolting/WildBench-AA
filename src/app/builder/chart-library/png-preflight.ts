export async function pngDimensions(png:Blob) {
  const bytes=new Uint8Array(await png.slice(0,24).arrayBuffer());
  if(bytes.length!==24 || ![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)) throw new TypeError("预检产物不是完整 PNG 文件头。");
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(view.getUint32(8)!==13 || view.getUint32(12)!==0x49484452) throw new TypeError("PNG 缺少起始 IHDR 尺寸。");
  const width=view.getUint32(16), height=view.getUint32(20);
  if(!width || !height) throw new RangeError("PNG 宽高无效。");
  let a=width,b=height; while(b) [a,b]=[b,a%b];
  return {width,height,ratio:width/a+":"+height/a};
}

/** A warning about authored clipping in the live paper, not a claim that
 * scrollable viewports will be cropped: the production renderer expands them. */
export function clippingWarnings(card:HTMLElement) {
  const labels:string[]=[];
  for(const el of card.querySelectorAll<HTMLElement>("h1,h2,h3,p,th,td,[data-frame-role]")) {
    if(el.closest('[data-export-exclude], [hidden]') || el.clientWidth===0 || el.clientHeight===0) continue;
    const css=getComputedStyle(el);
    const clippedX=/^(hidden|clip)$/.test(css.overflowX) && el.scrollWidth>el.clientWidth+1;
    const clippedY=/^(hidden|clip)$/.test(css.overflowY) && el.scrollHeight>el.clientHeight+1;
    if(clippedX || clippedY) {
      const name=(el.textContent??"").replace(/\s+/g," ").trim();
      labels.push((name||el.tagName).slice(0,36)); if(labels.length===4)break;
    }
  }
  return labels;
}
