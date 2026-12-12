import { readMatrixImportResult, type MatrixImportRequest, type ParsedMatrixResult } from "../../shared/matrix-import";
import { postLocal } from "./local-api";

export async function requestMatrixImport(request: MatrixImportRequest, signal: AbortSignal): Promise<ParsedMatrixResult> {
  return readMatrixImportResult(await postLocal("/api/v1/matrices/import", request, signal));
}
