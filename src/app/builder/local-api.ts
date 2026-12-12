/** Only stateless import requests are retried. A response never commits a board. */
export async function postLocal(path: string, body: object, signal: AbortSignal): Promise<unknown> {
  const payload = JSON.stringify(body);
  const options = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: payload,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  };
  for (let attempt = 1; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(path, options);
    } catch (error) {
      if (signal.aborted) throw error;
      if (options.signal.aborted) throw new Error("本机导入服务响应超时，请检查工作台是否正在运行。", { cause: error });
      if (attempt > 1) throw new Error(`无法连接本机导入服务 ${path}，请检查工作台是否正在运行。`, { cause: error });
      console.warn("Retrying local import", { path, attempt, error });
      continue;
    }
    if (response.ok) return response.json();
    if (attempt === 1 && response.status >= 500) {
      console.warn("Retrying local import", { path, attempt, status: response.status });
      continue;
    }
    if (response.headers.get("content-type")?.includes("application/json")) {
      const issue: unknown = await response.json();
      if (issue && typeof issue === "object" && "error" in issue && typeof issue.error === "string") {
        throw new Error(issue.error);
      }
    }
    throw new Error(`本机导入服务 ${path} 返回 HTTP ${response.status}，请确认前后端版本一致。`);
  }
}
