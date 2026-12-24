import { readDocumentJson, type JsonValue } from "../../shared/document-json";
import { readDatasetFields, readRankingProjectFields } from "../../shared/ranking";
import { object } from "../../shared/work-library";
import { normalizeDocument, type ItemKind } from "../../shared/work-items";
import { createHash } from "node:crypto";
import { parseCustomData, serializeCustomData } from "../../shared/model-card-records";
import type { MigrationInput } from "./migration";

// No browser APIs: the caller explicitly selects an isolated test fixture. Never scan a profile.
export function decodeLegacy(data: JsonValue): MigrationInput {
  if (!object(data) || typeof data.source !== "string" || !data.source.trim() || !Array.isArray(data.entries) ||
      !data.entries.length || data.entries.length > 128) throw new TypeError("请选择样例来源和原件。");
  const records: MigrationInput["records"] = [];
  let bytes = 0;
  for (const entry of data.entries) {
    if (!object(entry) || typeof entry.key !== "string" || !entry.key.trim() || typeof entry.raw !== "string") {
      throw new TypeError("样例原件须保留存储键和原始文本。");
    }
    const { key, raw } = entry;
    function record(suffix: string, read: () => Record<string, unknown>) {
      bytes += Buffer.byteLength(raw);
      if (records.length >= 128 || bytes > 32 * 1024 * 1024) throw new RangeError("请拆分样例包。");
      const identity = key + suffix;
      try {
        const body = JSON.parse(JSON.stringify(read()));
        records.push({ key: identity, raw, body });
      } catch (issue) {
        records.push({ key: identity, raw, body: null, reason: issue instanceof Error ? issue.message : "无法识别记录" });
      }
    }
    function item(kind: ItemKind, document: string) {
      return { kind, document: normalizeDocument(kind, document) };
    }
    let parsed: JsonValue;
    try { parsed = readDocumentJson(raw); }
    catch (e) { record("", () => { throw e; }); continue; }
    if ((key === "aa-builder-leaderboards-v2" || key.startsWith("aa-builder-leaderboards-preserved-v2:")) && object(parsed) && Array.isArray(parsed.boards) && parsed.boards.length) {
      const seen = new Set<string>();
      parsed.boards.forEach((board, index) => {
        const original = object(board) && typeof board.id === "string" ? board.id.trim() : "";
        const valid = original && !seen.has(original);
        if (valid) seen.add(original);
        record(valid ? ":" + original : "#damaged-" + index, () => {
          if (!valid || !object(board) || !object(board.dataset)) throw new TypeError("单榜 ID 缺失、重复或正文损坏。");
          const dataset = readDatasetFields(board.dataset);
          const reserved = new Set(dataset.models.map(row => row.rowId));
          dataset.models.forEach((row, i) => {
            if (row.rowId) return;
            let id = "legacy-" + i;
            while (reserved.has(id)) id = "_" + id;
            row.rowId = id;
            reserved.add(id);
          });
          return { updatedAt: typeof board.updatedAt === "string" && Number.isFinite(Date.parse(board.updatedAt))
            ? board.updatedAt : "1970-01-01T00:00:00.000Z", ...readRankingProjectFields(board, dataset) };
        });
      });
    } else if (key === "wildbench.matrix-recovery.v1" && Array.isArray(parsed) && parsed.length) {
      const seen = new Set<string>();
      for (const recovery of parsed) {
        const identity = createHash("sha256").update(JSON.stringify(recovery)).digest("hex");
        if (seen.has(identity)) continue;
        seen.add(identity);
        record(":" + identity, () => {
          if (!object(recovery) || typeof recovery.title !== "string" || typeof recovery.text !== "string" ||
              ("deletedId" in recovery && (typeof recovery.deletedId !== "string" || !recovery.deletedId.startsWith("work-")))) {
            throw new TypeError("矩阵待保存稿格式无效。");
          }
          return item("matrix", recovery.text);
        });
      }
    } else if (key === "wildbench-custom-models-v1") {
      record("", () => item("asset", JSON.stringify({ name: "自建模型卡库", color: "#475569", logo: null,
        modelLibrary: serializeCustomData(parseCustomData(raw)) })));
    } else if (key === "aa-builder-custom-logos-v1" && object(parsed) && Object.keys(parsed).length) {
      for (const [provider, logo] of Object.entries(parsed)) record(":" + provider, () => {
        if (typeof logo !== "string") throw new TypeError("旧图标格式无效。");
        return item("asset", JSON.stringify({ name: provider, color: "#475569", logo }));
      });
    } else if (key === "aa-builder-custom-providers-v1" && object(parsed) && Object.keys(parsed).length) {
      for (const [provider, value] of Object.entries(parsed)) record(":" + provider, () => {
        if (!object(value)) throw new TypeError("素材条目无效。");
        return item("asset", JSON.stringify({ ...value, name: provider }));
      });
    } else record("", () => {
      if (/^aa-builder-matrix-v2(:.+)?$/.test(key)) return item("matrix", raw);
      if (key.startsWith("wildbench.chart-library.v1:") && object(parsed) && typeof parsed.document === "string" &&
          (parsed.source === null || typeof parsed.source === "string") && typeof parsed.needsDownload === "boolean") {
        return item("chart", parsed.document);
      }
      throw new TypeError("存储键或文件格式不受支持。");
    });
  }
  return { source: data.source.trim(), records };
}
