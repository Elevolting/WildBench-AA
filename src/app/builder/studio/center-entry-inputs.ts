import { privateDerivedHandoffBindingOf } from "../../../shared/private-derived-handoff-binding";
import { readDocumentJson, type JsonObject } from "../../../shared/document-json";
import { object } from "../../../shared/work-library";
import { legacyFixtures } from "../../../shared/work-fixtures";
import { normalizeDocument, type Item } from "../../../shared/work-items";
import type { WorkSummary, WorkSnapshot } from "../../../shared/work-library";
import type { AssetInput } from "./asset-intent";
import type { ChartCreateInput } from "./center-chart-copy";
import type { MatrixInput } from "./matrix-create-intent";
import { WorkConflict } from "./work-conflict";

export type CenterEntry = WorkSnapshot | Item;
type Entry = CenterEntry;
type Kind = WorkSummary["kind"];

export function centerDocument(text: string) {
  const data = readDocumentJson(text);
  if (!object(data)) throw new TypeError("作品正文必须是 JSON 对象。");
  return data;
}

export function namedDocument(kind: Item["body"]["kind"], data: JsonObject, title: string | undefined) {
  if (!title) return JSON.stringify(data);
  if (kind === "asset") return JSON.stringify({ ...data, alias: title });
  if (kind === "chart") return JSON.stringify({ ...data, title });
  if (!object(data.spec)) throw new TypeError("矩阵正文缺少表格定义。");
  return JSON.stringify({ ...data, spec: { ...data.spec, title } });
}

/** These build ordinary input intents only. The React caller still owns the
 * checked directory/portable ingress and dispatch; committing, recovering and
 * private/protected projections belong to their dedicated existing paths. */
function newAsset(action: AssetInput["action"], { id, version, body }: Entry, alias?: string): AssetInput {
  if (!("kind" in body) || body.kind !== "asset" || body.id !== id) throw new WorkConflict("素材来源不一致。");
  const document = normalizeDocument("asset", namedDocument("asset", centerDocument(body.document), alias));
  return { action, source: action === "create" ? "" : id, version, body: { ...body, document } };
}

function chartInput({ body, id, version }: Entry, title?: string): ChartCreateInput {
  if (!("kind" in body) || body.kind !== "chart" || body.id !== id) {
    throw new WorkConflict("图表标识不一致，请重新选择。");
  }
  // Portable data retains its own title, original identity and envelope.
  if (title === undefined) return { action: "import", source: id, version, body };
  // A sample's temporary ID must not make the same template retry look new.
  const document = namedDocument("chart", centerDocument(body.document), title);
  return { action: "create", source: "", version: 0, body: { ...body, id: "", document } };
}

function matrixInput(action: MatrixInput["action"], entry: Entry, title?: string): MatrixInput {
  const { body, id, version } = entry;
  if (!("kind" in body) || body.kind !== "matrix" || body.id !== id) {
    throw new WorkConflict("矩阵标识不一致，请重新选择作品。");
  }
  const data = centerDocument(body.document);
  if(privateDerivedHandoffBindingOf(body.document))throw new WorkConflict("私有交接档案不能普通复制或自动随新库重绑；请使用专用交接入口。");
  if(data.version===6&&data.gainOrigin)throw new WorkConflict("普通复制／导入不会携带增益私有测量映射；请从原工作库的增益入口另建。");
  if(data.version===5&&data.fixedSideOrigin)throw new WorkConflict("请在原库固定侧对照入口选择并确认来源后另建；普通复制或导入不会带出私有映射。");
  const source = action === "create" ? "" : id;
  return { action, source, version,
    body: { ...body, id: source, document: namedDocument("matrix", data, title) } };
}

function create(kind: Kind): Entry {
  const id = crypto.randomUUID();
  const samples = legacyFixtures();
  if (kind === "ranking") {
    const body = JSON.parse(samples[0].raw).boards[0];
    body.dataset.models = [{ rowId: crypto.randomUUID(), name: "模型 1", provider: "自建", score: 0, cost: null, publicApi: null }];
    return { body, version: 0, id };
  }
  const text = kind === "matrix" ? samples[2].raw : kind === "chart" ? JSON.parse(samples[3].raw).document :
    JSON.stringify({ name: "自建厂商", color: "#7c3aed", logo: null });
  return { body: { id, kind, document: normalizeDocument(kind, text) }, version: 0, id };
}

export {
  newAsset as centerAssetInput, chartInput as centerChartInput,
  matrixInput as centerMatrixInput, create as centerTemplate,
};
