// DOM-free raster budget and numerical facts shared by single and batch PNG.
export const PNG_MAX_EDGE = 12_000;
export type PngRasterFacts = Readonly<{
  ratio:2|3|4; width:number; height:number; paper:"framed"|"custom"|"original"; nativeData:boolean;
}>;

/** Copy only adjudicated numerical/enumerated fields; never forward a renderer message. */
export function verifiedPngRasterFacts(facts:PngRasterFacts|undefined):PngRasterFacts|undefined {
  if(!facts)return;
  const {ratio,width,height,paper,nativeData}=facts;
  if((ratio!==2&&ratio!==3&&ratio!==4)||!Number.isSafeInteger(width)||width<1||
     !Number.isSafeInteger(height)||height<1||(paper!=="framed"&&paper!=="custom"&&paper!=="original")||
     typeof nativeData!=="boolean"||!pngRasterLimit({width,height}))return;
  return Object.freeze({ratio,width,height,paper,nativeData});
}

export function pngRasterLimit({width, height}: {width:number; height:number}) {
  const edge = width > PNG_MAX_EDGE || height > PNG_MAX_EDGE, pixels = width * height > 64_000_000;
  return edge && pixels ? "单边 12,000 像素和总计 6,400 万像素" : edge ? "单边 12,000 像素" : pixels ? "总计 6,400 万像素" : undefined;
}

/** A typed result lets preflight distinguish a proven dimension limit from a
 * transport/renderer failure. Transparent and authored papers share dimensions. */
export class PngRasterLimitError extends Error {
  readonly facts:PngRasterFacts|undefined;
  constructor(ratio: 2|3|4, pixels: {width:number;height:number}, limit: string,
      framed: boolean, aspect: {readonly width:number;readonly height:number}|null, nativeData: boolean) {
    const first=ratio>2 ? "先将 PNG 导出分辨率改为标准 2×，不改变作品或名单。" : "";
    const alternative=framed
      ? "可在“外框与画布”调整成品比例或纸张内边距；若仍超限，可另存副本分段展示。"
      : aspect ? "也可改用原始比例；若仍超限，可另存副本分段展示。"
      : "当前已经使用原始比例；若仍超限，可另存副本分段展示，不必删除原作的明细。";
    const keepAll=nativeData ? "若不想减少图上可见的明细，可试“打印 / 另存 PDF”的分页数据版；排版不同于原画布。可编辑原值请另存作品 JSON。" : "";
    super(`${ratio}× 导出需要 ${pixels.width} × ${pixels.height} 像素，超出${limit}的上限。${first}${alternative}${keepAll}`);
    this.name="PngRasterLimitError";
    this.facts=verifiedPngRasterFacts({ratio,width:pixels.width,height:pixels.height,paper:framed?"framed":aspect?"custom":"original",nativeData});
  }
}
