import { readDocumentJson } from "../../../shared/document-json";
import type { ChartSpec } from "../../../shared/charts/chart-spec";

const rawOnlyKinds: ReadonlySet<string> = new Set(["category","group","matrix","stack","share","radar","heatmap","multiples"]);

/** These native visuals never present a composite-score model. An unsupported
 * explicit historical field is not evidence for the built-in default either. */
export function copyGalleryTableAsUnscored(spec:ChartSpec, frozenSource:string):boolean {
  if(!rawOnlyKinds.has(spec.kind)||!("measures" in spec)||spec.kind==="benchmark-editions"||spec.weights!==undefined)return false;
  const original=readDocumentJson(frozenSource);
  if(original!==null&&typeof original==="object"&&Object.hasOwn(original,"weights")){
    throw new TypeError("原图含此图型未登记的权重字段；未创建副本，避免悄悄删掉或替换作者数据。");
  }
  return true;
}
