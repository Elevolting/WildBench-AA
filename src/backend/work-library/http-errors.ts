import type { Context } from "hono";

export function knownFailure(c: Context, issue: unknown, current?: () => unknown) {
  const code = issue instanceof Error && "code" in issue ? issue.code : null;
  if (code === "OPERATION_CONFLICT" || code === "VERSION_CONFLICT") {
    return c.json({ error: code, current: current?.() }, 409);
  }
  if (issue instanceof SyntaxError) return c.json({ error: "MALFORMED_JSON" }, 400);
  if (code === "WORK_TRASHED") return c.json({ error: "INVALID", reason: code }, 422);
  if (code === "INVALID" || issue instanceof RangeError || issue instanceof TypeError) {
    return c.json({ error: "INVALID" }, 422);
  }
}

export function failure(c: Context, issue: unknown, current?: () => unknown) {
  const response = knownFailure(c, issue, current);
  if (response) return response;
  throw issue;
}
