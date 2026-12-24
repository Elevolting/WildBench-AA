import { readParticipantTable } from "../../shared/participant-table";
import { MODEL_LABEL_MAX_LENGTH, RANKING_TEXT_LIMITS, type RankedModel } from "../../shared/ranking";
import { detectHeader } from "./header";
import { positionalColumns } from "../../shared/ranking-columns";
import { defaultTaskCostLabel } from "../../shared/ranking-measures";
import { axisCurrency, currencyNumberText, parseNumeric, parsePasteNumber, readNativePasteNumber, scoreNumberText } from "./number";
import type { ParsedTableResult, PasteNumberFormat, PasteScoreMappingNeeded } from "./types";

export function formatPasteReport({ models, skippedRows, unparsedFields, sourceDirection }: ParsedTableResult): string {
  return [`导入 ${models.length} 行，跳过 ${skippedRows.length} 行，${unparsedFields.length} 个字段未解析。`,
    ...(sourceDirection ? ["已按原生表头对应的导出数字格式读取（小数点，无千位分隔）。"] : []),
    ...skippedRows, ...unparsedFields].join(" ");
}

function parsePublicApi(raw: string | undefined): boolean | null | undefined {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (["", "null", "-", "—", "未标注", "未知", "unknown"].includes(value)) return null;
  if (["true", "1", "yes", "y", "是", "公开", "公开api"].includes(value)) return true;
  if (["false", "0", "no", "n", "否", "无", "无公开api"].includes(value)) return false;
  return undefined;
}

function parseFeatured(raw: string | undefined): boolean | undefined {
  if (!raw) return undefined;
  const value = raw.trim().toLowerCase();
  if (["true", "1", "yes", "y", "是", "精选"].includes(value)) return true;
  if (["false", "0", "no", "n", "否"].includes(value)) return false;
  return undefined;
}

const missingNumbers = new Set(["", "-", "—", "null", "n/a", "na", "无"]);

export function parsePastedTable(
  rawText: string, format: PasteNumberFormat, currentMetric: string, selectedScore: number | null, currentCostLabel: string | undefined,
): ParsedTableResult | PasteScoreMappingNeeded {
  const {rows,table} = readParticipantTable(rawText,"ranking");
  if (!rows.length) throw new Error("粘贴内容为空，请粘贴至少 1 行模型数据。");
  const header = rows[0].cells;
  const detectedHeader = detectHeader(header, currentMetric, selectedScore);
  if (detectedHeader && "scoreColumns" in detectedHeader) {
    if (rows.length === 1) throw new Error("未能解析出有效模型行，请确认表头下方有模型数据。");
    return detectedHeader;
  }
  const map = detectedHeader?.map ?? positionalColumns;
  const scoreLabel = detectedHeader?.labels?.metric ??
    (detectedHeader && /^(?:指数|评分|index|rating)$/i.test(header[map.score]) ? header[map.score] : currentMetric);
  const scoreCurrency = axisCurrency(scoreLabel);
  const costCurrency = axisCurrency(detectedHeader?.labels?.costLabel ?? currentCostLabel ?? defaultTaskCostLabel);
  const nativeFormat = detectedHeader?.sourceDirection !== undefined;
  const readNumber = nativeFormat ? readNativePasteNumber :
    (raw: string, text: string, location: string, model: string) => parsePasteNumber(raw, text, format, location, model);
  const readAnnotation = nativeFormat ? readNativePasteNumber :
    (_raw: string, text: string) => parseNumeric(text, format);

  const startIndex = detectedHeader ? 1 : 0;
  const columnCount = detectedHeader ? header.length : 6;
  const models: RankedModel[] = [];
  const skippedRows: string[] = [];
  const unparsedFields: string[] = [];

  for (let index = startIndex; index < rows.length; index += 1) {
    const { cells, firstLine, lastLine } = rows[index];
    const row = firstLine === lastLine ? String(firstLine) : `${firstLine}–${lastLine}`;
    const name = cells[map.name] ?? "";
    const model = name ? `（模型「${name.replace(/\s+/g, " ")}」）` : "";
    if (cells.length > columnCount) {
      throw new Error(`第 ${row} 行第 ${columnCount + 1} 列起有多余数据「${cells[columnCount]}」${model}。CSV 中含逗号的单元格请加双引号，也可粘贴制表符分隔的表格。`);
    }

    const label = (column: number, fallback: string) => detectedHeader ? header[column] : fallback;
    const location = (column: number, fallback: string) => `第 ${row} 行第 ${column + 1} 列「${label(column, fallback)}」`;
    const scoreCell = cells[map.score] ?? "";
    const [, rawScore = scoreCell, inlineCi, inlineVotes] = detectedHeader?.rankedExport
      ? /^(.*?)(?:\s*±\s*(.+?))?(?:\s*（\s*(.+?)\s*票\s*）)?$/.exec(scoreCell) ?? []
      : [];
    const scoreLocation = location(map.score, "分数");
    const scoreText = currencyNumberText(scoreNumberText(rawScore), scoreCurrency, scoreLocation, model);
    const score = readNumber(scoreCell, scoreText, scoreLocation, model);
    if (score !== null && Math.abs(score) > 1e9) {
      throw new RangeError(`${scoreLocation}的「${scoreCell}」${model}超出 −10 亿到 10 亿的分数范围。`);
    }
    if (table && (!name || score===null)) throw new TypeError(`第 ${row} 行须有模型名和真实分数；缺测不会补 0，整表未导入。`);
    if (!name || score === null) {
      skippedRows.push(!name
        ? `第 ${row} 行第 ${map.name + 1} 列缺少模型名，已跳过该行。`
        : `${location(map.score, "分数")}需要有效数字（原文「${scoreCell}」）${model}，已跳过该行。`);
      continue;
    }

    if (name.length > MODEL_LABEL_MAX_LENGTH) {
      throw new RangeError(`第 ${row} 行第 ${map.name + 1} 列模型名称及档位超过 ${MODEL_LABEL_MAX_LENGTH} 字符，请缩短后再导入。`);
    }
    const boundedText = (field: keyof typeof RANKING_TEXT_LIMITS, fallback: string): string | undefined => {
      const value = cells[map[field]];
      const limit = RANKING_TEXT_LIMITS[field];
      if (value && value.length > limit) {
        throw new RangeError(`${location(map[field], fallback)}${model}有 ${value.length} 字符，上限为 ${limit}。请缩短后再导入。`);
      }
      return value;
    };
    const provider = boundedText("provider", "厂商") || "Custom";
    const endpoint = boundedText("endpoint", "端点");
    const serviceTier = boundedText("serviceTier", "服务档位");
    const optionalNumber = (field: "cost" | "taskMinutes", fallback: string, currency: string | null): number | null => {
      const column = map[field];
      const raw = cells[column] ?? "";
      if (missingNumbers.has(raw.toLowerCase())) return null;
      const heading = label(column, fallback);
      const fieldLocation = location(column, fallback);
      const numberText = currencyNumberText(raw, currency, fieldLocation, model);
      const value = readNumber(raw, numberText, fieldLocation, model);
      if (value !== null && value > 1e9) {
        throw new RangeError(`${fieldLocation}的「${raw}」${model}超过 10 亿的上限。`);
      }
      if (field === "cost" && value !== null && value > 0 && value < 1e-6) {
        throw new RangeError(`${fieldLocation}的「${raw}」${model}低于最小正值 0.000001，请核对原值和单位。`);
      }
      if (value !== null && value >= 0) return value;
      unparsedFields.push(`第 ${row} 行（${name}）第 ${column + 1} 列「${heading}」需要非负数字（原文「${raw}」），已留空。`);
      return null;
    };
    const cost = optionalNumber("cost", "成本", costCurrency);
    const taskMinutes = optionalNumber("taskMinutes", "每任务耗时（分钟）", null);
    const publicApi = parsePublicApi(cells[map.publicApi]);
    if (publicApi === undefined) {
      unparsedFields.push(`第 ${row} 行（${name}）第 ${map.publicApi + 1} 列「${label(map.publicApi, "公开API")}」无法识别「${cells[map.publicApi]}」，已标为未知。可填写 true、false 或留空。`);
    }
    const featured = parseFeatured(cells[map.featured]);
    const annotation = (field: "ci" | "votes", inline: string | undefined, title: string) => {
      const column = map[field];
      const raw = cells[column] ?? "";
      if (missingNumbers.has(raw.toLowerCase())) return { value: inline, at: `${scoreLocation}的${title}` };
      const at = location(column, title);
      if (inline !== undefined) throw new TypeError(`${at}${model}与分数单元格重复填写了${title}，请只保留一处。`);
      return { value: raw, at };
    };
    const { value: rawCi, at: ciLocation } = annotation("ci", inlineCi, "置信区间半宽");
    const { value: rawVotes, at: votesLocation } = annotation("votes", inlineVotes, "票数");
    const ci = rawCi === undefined ? null : readAnnotation(rawCi,
      currencyNumberText(rawCi, scoreCurrency, ciLocation, model)
        .replace(/(?:%|\s+(?:分|Elo|tok\/s|ms))$/i, ""), ciLocation, model);
    const votes = rawVotes === undefined ? null : readAnnotation(rawVotes,
      currencyNumberText(rawVotes, null, votesLocation, model), votesLocation, model);
    const validCi = ci !== null && ci >= 0 && ci <= 1e6;
    const validVotes = votes !== null && votes >= 0 && votes <= 1e9 && Number.isInteger(votes);
    if (rawCi !== undefined && !validCi) {
      unparsedFields.push(`${ciLocation}${model}「${rawCi}」应为 0 到 1,000,000 之间的数值，已留空。`);
    }
    if (rawVotes !== undefined && !validVotes) {
      unparsedFields.push(`${votesLocation}${model}「${rawVotes}」须为 0 到 1,000,000,000 之间的整数，已留空。`);
    }

    const info=table?.cells.get(firstLine);
    if (info?.participant && (rawCi!==undefined || rawVotes!==undefined)) throw new TypeError(`第 ${row} 行的参评项置信度或票数需绑定原测；请使用完整 JSON。`);
    models.push({
      ...(info?.rowId && {rowId:info.rowId}), ...(info?.participant && {participant:info.participant}),
      name,
      provider,
      score,
      cost,
      publicApi: publicApi ?? null,
      ...(validCi ? { ci } : {}),
      ...(validVotes ? { votes } : {}),
      ...(endpoint ? { endpoint } : {}),
      ...(serviceTier ? { serviceTier } : {}),
      // Blank portable cells represent an unspecified field; a marked missing value is explicit.
      ...(taskMinutes !== null || (map.taskMinutes >= 0 && Boolean(cells[map.taskMinutes]?.trim())) ? { taskMinutes } : {}),
      ...(featured === undefined ? {} : { featured }),
    });
  }

  if (table && unparsedFields.length) throw new TypeError("参评交换表含无效字段，整表未导入："+unparsedFields[0]);
  if (!models.length) {
    throw new Error(skippedRows[0] ?? "未能解析出有效模型行，请确认表头下方有模型数据。");
  }

  return { models, skippedRows, unparsedFields, ...detectedHeader?.labels,
    ...(detectedHeader?.mappedScore ? { mappedScore: true } : {}),
    ...(detectedHeader?.sourceDirection ? { sourceDirection: detectedHeader.sourceDirection } : {}),
    ...(detectedHeader?.legacyScoreColumn ? { legacyScoreColumn: detectedHeader.legacyScoreColumn } : {}) };
}
