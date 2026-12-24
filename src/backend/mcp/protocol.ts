import type { CallToolResult, InputRequiredResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Session } from "./access";
import { fail, logProblem, workProblem } from "./diagnostics";

export const maxPage = 50;
export const page = { offset: z.int().min(0).optional(), limit: z.int().min(1).max(maxPage).optional() };
export const searchTerm = z.string().trim().min(1).max(120).regex(/^[^\p{Cc}]+$/u);
export const readOnly = { readOnlyHint: true, openWorldHint: false };
export const change = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

export function slice<T>(rows: readonly T[], args: { offset?: number; limit?: number }) {
  const offset = args.offset ?? 0;
  const items = rows.slice(offset, offset + (args.limit ?? 20));
  return { offset, total: rows.length, nextOffset: offset + items.length < rows.length ? offset + items.length : null, items };
}

export function result(data: object): CallToolResult {
  const text = JSON.stringify(data);
  if (Buffer.byteLength(text) > 256 * 1024) fail("RESULT_LIMIT", "结果超过 256 KiB，请缩小每页行数或指定指标。");
  return { structuredContent: { ...data }, content: [{ type: "text", text }] };
}

type Reply = CallToolResult | InputRequiredResult;
export async function checked(session: Session, library: string, action: () => Reply | Promise<Reply>): Promise<Reply> {
  try {
    session.check(library);
    return await action();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const issue = workProblem(error) ?? { code: "INVALID_RECORD", message: "记录格式或适用范围校验失败，请在工作台核对所选作品和版本。" };
    if (!("toolError" in error)) logProblem("mcp.failure", error, issue);
    return { ...result(issue), isError: true };
  }
}

export function read(session: Session, library: string, query: () => object) {
  return checked(session, library, () => result(query()));
}
