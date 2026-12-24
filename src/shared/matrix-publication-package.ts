import { recomputePublication, type PublicationSnapshot, type PublicationRecord } from "./matrix-publication-snapshot";
import { checkPublicationScope, type PublicationExport } from "./publication-scope";
import { publicationArchive } from "./publication-archive";
import { rankedPublicationRows } from "./ranking-publication-snapshot";

const encoder = new TextEncoder();

async function sha(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, "0")).join("");
}

export function csvCell(cell: string | number | null): string {
  if (cell === null) return "";
  if (typeof cell === "number") return String(cell);
  const protectedCell = /^[\t\r\n]|^[\p{White_Space}\p{Cf}]*[=+\-@]/u.test(cell) ? "'" + cell : cell;
  return '"' + protectedCell.replaceAll('"', '""') + '"';
}

function methodology(schema: 1 | 2 | 3, offline: boolean) {
  const count = offline ? "五" : "四";
  const entry = offline ? "解压后打开 index.html 查看本期只读榜单。网页与数据来自同一份已发布快照。\n" : "";
  if (schema === 3) return `# 复算方法 / Ranking publication schema 3

publication.json 冻结单榜已保存的可见主指标名单：先移除隐藏行，按计分顺序或手动顺序取 Top N，topN=0 表示全部可见行。
只在本包名单内复算。values[0] 为主指标原值，0 有效；weightedScore 等于原值，不做归一化，不从其他作品取数。
columns[0].better 为 lower 时越低越好，higher 时越高越好。名次为 1 加严格领先者数量；精确同分并列（1、1、3）。
displayOrder=manual 时保留手动显示顺序，否则按方向排序；展示位置 position 不是竞争名次 rank。
用行 ID 匹配，端点与档位不代填。CSV 有公式风险的文本前缀单引号；以 JSON 为准。
仅 includePublicSources 为真时附作者明确允许公开的出处。sources.json 的 rowId 对应主指标列 score；
datasetVersion 为数据集版本，handEdited 表示当前主指标与记录的原值不同。未列出的成绩不从现稿补全。网址未联网核验。
${entry}SHA256SUMS 核对本包${count}份内容文件；校验不是签名。
`;
  return `# 复算方法 / Matrix publication schema ${schema}

取 publication.json 中冻结的有序名单及原值，禁止加入隐藏行或重新从当前作品取数。
只给 role=score 且 weight>0 的列计分。null 是缺测，0 是有效原值。
覆盖 measured/possible 分别是已测计分列数及计分列总数；completeOnly 为真时，只有覆盖完整的行参与。
participants 记录图示参评，不是计分筛选条件；不会把已发布的原值重写为缺测。

raw 模式：用原值加权。normalized 模式：使用各列冻结的 min/max；
higher 用 (x-min)/(max-min)，lower 用 (max-x)/(max-min)，min=max 时取 1；再乘以 100。
将已测计分值乘权重后求和，再除以这些已测项的权重和。一项时直接取该项分。
按综合分降序；精确同分保留已冻结的显示顺序。CSV 首列是显示位置，不是竞争名次。
CSV 第 8 列起按 JSON columns 的顺序读原值；列名可能与前 7 个固定字段重名。
CSV 有公式风险的文本单元格会前缀单引号；JSON 是原值及文本的权威来源。

sources.json 只描述本包冻结来源。${schema === 1 ? "快照格式没有冻结外部评测出处，不能据此证明外部数据来源。" :
    "citations 按公开行与计分列顺序列出测量出处。用 rowId 和 columnId 匹配原值，datasetVersion 为数据集版本，handEdited 为作者声明的手改状态。未列出的格子无公开出处，不从现稿补齐。网址是引用，不代表已联网核实。"}
${entry}SHA256SUMS 校验本包${count}个内容文件的字节；校验不是签名，不证明发布者身份。
`;
}

/** Export only the verified projection, not its work-library record or draft. */
export async function verifiedPublicProjection(record: PublicationRecord, mode: PublicationExport) {
  const { snapshot, version, digest } = record;
  if (!Number.isSafeInteger(version) || version <= 0 || !/^[a-f0-9]{64}$/.test(digest)) {
    throw new TypeError("发布版本或摘要无效。");
  }
  const body = JSON.stringify(snapshot);
  if (await sha(body) !== digest) throw new TypeError("发布原值与已存摘要不符。");
  // All artifact inputs come from the same immutable byte string, even if a
  // caller modifies its original object while Web Crypto is pending.
  const frozen = JSON.parse(body) as PublicationSnapshot;
  recomputePublication(frozen);
  checkPublicationScope(frozen, mode);
  return { frozen, body, version, digest };
}

export async function preparePublicationFiles(record: PublicationRecord, mode: "standard" | "offline") {
  const { frozen, body, version, digest } = await verifiedPublicProjection(record, mode);
  const { rows, columns, schema, citations } = frozen;
  const csv = (frozen.kind === "ranking" ? [
    ["position", "row_id", "name", "provider", "weighted_score", "measured", "possible", "score", "endpoint", "service_tier", "model_version", "reasoning_effort", "rank"],
    ...rankedPublicationRows(frozen).map(({ row, position, rank }) => [position, row.id, row.name, row.provider,
      row.weightedScore, row.measured, row.possible, row.values[0], row.endpoint ?? null, row.serviceTier ?? null,
      row.modelVersion ?? null, row.reasoningEffort ?? null, rank]),
  ] : [
    ["position", "row_id", "name", "provider", "weighted_score", "measured", "possible", ...columns.map(c => c.id)],
    ...rows.map((row, index) => [index + 1, row.id, row.name, row.provider, row.weightedScore,
      row.measured, row.possible, ...row.values]),
  ]).map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  const sourceKind = frozen.kind === "ranking" ? "local-ranking-publication" : "local-matrix-publication";
  const citationStatus = schema === 1 ? "not-frozen-in-snapshot-schema-1" :
    citations?.length ? "frozen-public-measurements" : "no-public-measurements-declared";
  const sources = JSON.stringify({ schema, sourceKind, version, snapshotSha256: digest,
    citations: citations ?? [], citationStatus }, null, 2) + "\n";
  const files: ReadonlyArray<readonly [string, string]> = [
    ["publication.json", body], ["rankings.csv", csv], ["methodology.md", methodology(schema, mode === "offline")], ["sources.json", sources],
  ];
  return { frozen, version, digest, files };
}

export async function checksummedPublication(files: ReadonlyArray<readonly [string, string]>, maxBytes: number) {
  const checks = await Promise.all(files.map(async ([name, text]) => (await sha(text)) + "  " + name));
  return publicationArchive([...files, ["SHA256SUMS", checks.join("\n") + "\n"]], maxBytes);
}

export async function buildMatrixPublicationPackage(record: PublicationRecord) {
  const { files } = await preparePublicationFiles(record, "standard");
  return checksummedPublication(files, 4 * 1024 * 1024);
}
