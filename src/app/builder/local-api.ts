import { apiPrefix, importRoutes } from "../../shared/import-api";
import { readDocumentJson, type JsonValue } from "../../shared/document-json";
import { readRankingImportResult, type RankingImportRequest, type RankingImportResult } from "../../shared/ranking-import";
import { readMatrixImportResult, type MatrixImportRequest, type ParsedMatrixResult } from "../../shared/matrix-import";

type ImportMessage =
  | { path: typeof importRoutes.rankings; body: RankingImportRequest }
  | { path: typeof importRoutes.matrices; body: MatrixImportRequest };

function responsePayload(response: Response, path: string, text: string): JsonValue {
  const description = `本机导入服务 ${path} 返回 HTTP ${response.status}`;
  if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new TypeError(`${description}，响应不是 JSON。请确认工作台与本机导入服务使用相同版本。`);
  }
  let result: JsonValue;
  try {
    result = readDocumentJson(text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new SyntaxError(`${description}，无法读取 JSON 响应。请重启本机服务后重试。`, { cause: error });
  }
  if (response.ok) return result;
  if (result && typeof result === "object" && "error" in result && typeof result.error === "string") {
    throw new Error(`${result.error}（HTTP ${response.status}）`);
  }
  throw new Error(`${description}，未提供错误说明。请确认前后端版本一致。`);
}

/** Only stateless import requests are retried. A response never commits a board. */
async function postLocal(message: ImportMessage, signal: AbortSignal): Promise<JsonValue> {
  const path = apiPrefix + message.path;
  const options = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(message.body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  };
  for (let attempt = 1; ; attempt++) {
    let response: Response;
    let text: string;
    try {
      response = await fetch(path, options);
      text = await response.text();
    } catch (error) {
      if (signal.aborted) throw error;
      if (options.signal.aborted) throw new Error(`本机导入服务 ${path} 响应超时，请检查工作台是否正在运行。`, { cause: error });
      if (attempt > 1) throw new Error(`无法连接本机导入服务 ${path}，请检查工作台是否正在运行。`, { cause: error });
      console.warn("Retrying local import", { path, attempt, error });
      continue;
    }
    if (attempt === 1 && response.status >= 500) {
      console.warn("Retrying local import", { path, attempt, status: response.status });
      continue;
    }
    return responsePayload(response, path, text);
  }
}

export async function requestRankingImport(body: RankingImportRequest, signal: AbortSignal): Promise<RankingImportResult> {
  return readRankingImportResult(await postLocal({ path: importRoutes.rankings, body }, signal));
}

export async function requestMatrixImport(body: MatrixImportRequest, signal: AbortSignal): Promise<ParsedMatrixResult> {
  return readMatrixImportResult(await postLocal({ path: importRoutes.matrices, body }, signal));
}
