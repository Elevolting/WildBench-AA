import { RANKING_MODEL_LIMIT, readDataset } from "../../shared/ranking";
import type { RankingImportRequest, RankingImportResult } from "../../shared/ranking-import";
import { formatPasteReport, parsePastedTable } from "./parse";
import { pastedLeaderboard, pasteNeedsDirection } from "./apply";

function readRequest(input: unknown): RankingImportRequest {
  if (!input || typeof input !== "object" ||
      !("rawText" in input) || typeof input.rawText !== "string" ||
      !("format" in input) || (input.format !== "decimal-point" && input.format !== "decimal-comma") ||
      !("mode" in input) || (input.mode !== "replace" && input.mode !== "append") ||
      !("dataset" in input) || !("draftCount" in input) || typeof input.draftCount !== "number" ||
      !Number.isSafeInteger(input.draftCount) || input.draftCount < 0) {
    throw new TypeError("请提供表格原文、数字格式、导入方式、目标榜单和草稿行数。");
  }
  const selectedScore = "selectedScore" in input ? input.selectedScore : null;
  const direction = "direction" in input ? input.direction : null;
  if (selectedScore !== null && (typeof selectedScore !== "number" || !Number.isSafeInteger(selectedScore) || selectedScore < 0)) {
    throw new TypeError("源分数列需使用从 0 开始的整数列号。");
  }
  if (direction !== null && direction !== "asc" && direction !== "desc") {
    throw new TypeError("优选方向须为 asc 或 desc。");
  }
  return {
    rawText: input.rawText, format: input.format, mode: input.mode, selectedScore, direction,
    dataset: readDataset(JSON.stringify(input.dataset)), draftCount: input.draftCount,
  };
}

export function importRanking(input: unknown): RankingImportResult {
  const { rawText, format, dataset, selectedScore, direction, mode, draftCount } = readRequest(input);
  const parsed = parsePastedTable(rawText, format, dataset.metric, selectedScore, dataset.costLabel);
  if ("scoreColumns" in parsed) {
    return { kind: "choose-column", columns: parsed.scoreColumns, costLabel: parsed.sourceCostLabel };
  }
  if (mode === "replace" && !direction && pasteNeedsDirection(parsed, dataset.metric)) {
    return { kind: "choose-direction", column: parsed.legacyScoreColumn ?? null, costLabel: parsed.costLabel ?? null };
  }
  if (mode === "append" && draftCount + parsed.models.length > RANKING_MODEL_LIMIT) {
    throw new RangeError(`当前草稿已有 ${draftCount} 条模型，追加 ${parsed.models.length} 条将超过 ${RANKING_MODEL_LIMIT} 条上限。请减少导入条数或删除草稿中的模型。`);
  }
  return {
    kind: "ready",
    dataset: pastedLeaderboard(dataset, parsed, mode, direction),
    report: formatPasteReport(parsed),
  };
}
