import { setImmediate as nextTurn } from "node:timers/promises";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { batchLimit, publicationBatchByteLimit, runPublicationQueue, type BatchStatus } from "../../shared/publication-batch";
import { libraryId, version, workId, type Session } from "./access";
import { fail, logProblem, workProblem, type Problem } from "./diagnostics";
import { exportDestination, fileProblem, type ExportFolder, type OutputFile } from "./export-files";
import { chartReceipt, destination } from "./approval";
import { chartProof } from "./charts";
import { publicationCsv, verifiedEdition } from "./publications";
import { checked, change, read, readOnly, result } from "./protocol";
import { createBatchRenderer, type BatchRenderer } from "./render";

const source = { id: workId, version, digest: z.string().regex(/^[a-f0-9]{64}$/) };
const pick = z.union([
  z.strictObject({ ...source, format: z.enum(["csv", "json"]) }),
  z.strictObject({ ...source, format: z.enum(["png", "chart-json"]), chartOperationId: chartReceipt }),
]);
const identity = { library: libraryId, batchId: z.uuidv4() };
const start = z.strictObject({ ...identity, items: z.array(pick).min(1).max(batchLimit) });
type Picked = z.infer<typeof pick>;
interface Job {
  ordinal: number;
  sourceSlot: number;
  pick: Picked;
  status: BatchStatus;
  attempts: number;
  error?: string;
  errorCode?: string;
  errorStage?: JobStage;
  output?: OutputFile;
}
type JobStage = "read" | "render" | "write";
interface Batch {
  batchId: string;
  folder: string;
  plan: string;
  jobs: Job[];
  run: number;
  controller?: AbortController;
  manifest?: string;
  failure?: Problem;
  warning?: Problem;
  files: ExportFolder;
}

function report(batch: Batch) {
  return { batchId: batch.batchId, folder: batch.folder, running: !!batch.controller, run: batch.run,
    cancelling: batch.controller?.signal.aborted ?? false, manifest: batch.manifest,
    ...(batch.warning && { warning: batch.warning }),
    ...(batch.failure && { error: batch.failure.message, errorCode: batch.failure.code, errorStage: "manifest" }),
    jobs: batch.jobs.map(({ ordinal, sourceSlot, pick, status, attempts, error, errorCode, errorStage, output }) => ({
      ordinal, sourceSlot, version: pick.version, digest: pick.digest, format: pick.format, status, attempts,
      ...(status === "failed" && { error, errorCode, errorStage }), ...output,
    })) };
}


function readItem(session: Session, item: Picked) {
  const pin = { library: session.library, ...item };
  const { board, record } = verifiedEdition(session, pin);
  if (item.format === "csv") return { kind: "data" as const, text: publicationCsv(board, pin.version) };
  if (item.format === "json") return { kind: "data" as const, text: JSON.stringify(record.snapshot) };
  if (!("chartOperationId" in item)) fail("NO_CHART", "图表导出需要已确认的制图回执。");
  const operationId = item.chartOperationId;
  const id = destination({ ...pin, operationId });
  const { kind } = session.work(id);
  if (kind !== "matrix" && kind !== "chart") fail("NO_CHART", "此回执未绑定图表或矩阵。");
  const saved = session.store.workReceipt(id, operationId, kind);
  if (saved?.acceptedVersion !== 1) fail("NO_CHART", "没有可用的原始制图回执，请核对来源和回收站。");
  const { document } = session.revision({ id, library: session.library, version: 1 }).body;
  if (typeof document !== "string" || !operationId.endsWith("-" + chartProof(pin, document))) {
    fail("CHART_CONFLICT", "制图回执、快照版本或图表内容不一致。");
  }
  return { kind, text: document };
}

function outputName(job: Job) {
  const prefix = String(job.ordinal).padStart(2, "0") + "-v" + job.pick.version + "-" + job.pick.digest.slice(0, 12);
  const attempt = job.attempts === 1 ? "" : "-r" + job.attempts;
  return prefix + attempt + (job.pick.format === "chart-json" ? "-chart.json" : "." + job.pick.format);
}

function itemProblem(error: Error, stage: JobStage) {
  const issue = workProblem(error);
  if (issue) return issue;
  if (stage === "write") return fileProblem(error);
  if (stage === "render") return error.name === "TimeoutError"
    ? { code: "CANVAS_TIMEOUT", message: "等待画布或下载超时，请在工作台核对图表后重试。" }
    : { code: "RENDER_FAILED", message: "未能生成图片，请检查浏览器、成图尺寸及图表数据。" };
  return { code: "EXPORT_READ", message: "读取失败，请核对发布版、制图回执和原工作库。" };
}

async function execute(session: Session, batch: Batch, job: Job, renderer: BatchRenderer, signal: AbortSignal): Promise<Job> {
  let phase: JobStage = "read";
  try {
    await nextTurn();
    if (signal.aborted) return job;
    session.check(session.library);
    const { kind, text } = readItem(session, job.pick);
    phase = "render";
    const { bytes, dimensions } = job.pick.format === "png" && kind !== "data"
      ? await renderer.render(kind, text) : { bytes: Buffer.from(text), dimensions: undefined };
    if (signal.aborted) return job;
    const used = batch.jobs.reduce((n, item) => n + (item.output?.bytes ?? 0), 0);
    if (used + bytes.length > publicationBatchByteLimit) fail("BATCH_LIMIT", "本批超过 32 MiB，请拆分批次。");
    phase = "read";
    session.check(session.library);
    if (job.pick.format === "png" && readItem(session, job.pick).text !== text) fail("CHART_CONFLICT", "等待期间图表已变化。");
    phase = "write";
    const output = batch.files.write(outputName(job), bytes);
    return { ...job, status: "success", output: { ...output, ...dimensions } };
  } catch (error) {
    if (signal.aborted) return job;
    if (!(error instanceof Error)) throw error;
    const issue = itemProblem(error, phase);
    if (!("toolError" in error)) logProblem("mcp.export." + phase, error, issue);
    return { ...job, status: "failed", error: issue.message, errorCode: issue.code, errorStage: phase };
  }
}

function finish(batch: Batch): Batch {
  const file = "manifest-" + String(batch.run).padStart(2, "0") + ".json";
  const settled = { ...batch, controller: undefined, failure: undefined, manifest: file };
  try {
    batch.files.write(file, Buffer.from(JSON.stringify(report(settled), null, 2) + "\n"));
    return settled;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const reason = fileProblem(error);
    const failure = { code: reason.code, message: "清单未写入。" + reason.message + "请用 retry_manifest 单独补写清单。" };
    logProblem("mcp.export.manifest", error, failure);
    return { ...settled, manifest: undefined, failure };
  }
}

function verifyOutputs(batch: Batch) {
  for (const job of batch.jobs) {
    if (!job.output) continue;
    try { batch.files.verify(job.output); }
    catch (error) {
      if (!(error instanceof Error)) throw error;
      const issue = fileProblem(error);
      fail(issue.code, "第 " + job.ordinal + " 项核验失败。" + issue.message);
    }
  }
}

export function registerExports(server: McpServer, session: Session, root: string) {
  const openFolder = exportDestination(root);
  const batches = new Map<string, Batch>();
  const find = (id: string) => batches.get(id) ?? fail("BATCH_NOT_FOUND", "此连接中没有指定批次。");
  let active: Promise<void> | undefined;
  function requireIdle() {
    if (active) fail("BUSY", "已有批次在运行，请查询进度或取消后再试。");
  }
  function launch(batch: Batch, ordinal: number | undefined) {
    const { batchId } = batch;
    const controller = new AbortController();
    const renderer = createBatchRenderer(session, controller.signal);
    let running: Batch = { ...batch, controller, run: batch.run + 1, manifest: undefined, failure: undefined, warning: undefined };
    active = runPublicationQueue(batch.jobs, {
      active: () => !controller.signal.aborted, onlyOrdinal: ordinal,
      update: jobs => {
        running = { ...running, jobs };
        batches.set(batchId, running);
      },
      execute: job => execute(session, running, job, renderer, controller.signal),
    }).finally(async () => {
      const warning = await renderer.close();
      if (warning) running = { ...running, warning };
    }).then(jobs => {
      batches.set(batchId, finish({ ...running, jobs }));
    }).finally(() => { active = undefined; });
    return result(report(running));
  }
  server.registerTool("start_export", {
    description: "在启动时限定的目录内建立独立批次。CSV 与 JSON 使用发布快照，PNG 和 chart-json 使用匹配制图回执的首版草稿。批次 ID 为新的 UUID v4。",
    inputSchema: start, annotations: { ...change, idempotentHint: true },
  }, args => checked(session, args.library, () => {
    const { items, batchId } = args;
    if (!session.browser && items.some(item => item.format === "png")) {
      fail("BROWSER", "本次只授权了数据导出。生成 PNG 需要在启动参数中选择浏览器。");
    }
    const plan = JSON.stringify(items);
    const previous = batches.get(batchId);
    if (previous) {
      if (previous.plan !== plan) fail("BATCH_CONFLICT", "同一批次 ID 不能更换清单。");
      return result(report(previous));
    }
    requireIdle();
    if (batches.size >= 64) fail("SESSION_LIMIT", "此连接已保留 64 份清单，请保存所需清单后重连。");
    if (new Set(items.map(i => JSON.stringify(i))).size !== items.length) fail("DUPLICATE_ITEM", "批次含重复项。");
    const sources = [...new Set(items.map(i => i.id))];
    const jobs = items.map((pick, i): Job => ({ ordinal: i + 1, pick, sourceSlot: sources.indexOf(pick.id) + 1,
      status: "queued", attempts: 0 }));
    const folder = "wildbench-" + batchId;
    return launch({ batchId, folder, plan, jobs, run: 0, files: openFolder(folder) }, undefined);
  }));
  server.registerTool("export_status", {
    description: "查询本次连接中的进度、成品相对路径、尺寸、校验值与错误。", inputSchema: z.strictObject(identity), annotations: readOnly,
  }, args => read(session, args.library, () => report(find(args.batchId))));
  server.registerTool("cancel_export", {
    description: "取消剩余任务，已完成的文件保持不变。", inputSchema: z.strictObject(identity), annotations: change,
  }, args => checked(session, args.library, () => {
    const batch = find(args.batchId);
    batch.controller?.abort();
    return result(report(batch));
  }));
  server.registerTool("retry_export", {
    description: "只重试一项已失败或取消的任务，使用新文件名和新清单。",
    inputSchema: z.strictObject({ ...identity, ordinal: z.int().min(1).max(batchLimit) }), annotations: change,
  }, args => checked(session, args.library, () => {
    const batch = find(args.batchId);
    const status = batch.jobs[args.ordinal - 1]?.status;
    requireIdle();
    if (status !== "failed" && status !== "cancelled") fail("NOT_RETRYABLE", "只能重试已结束的失败项或取消项。");
    verifyOutputs(batch);
    return launch(batch, args.ordinal);
  }));
  server.registerTool("retry_manifest", {
    description: "仅补写本连接中未能保存的批次清单。先核对已完成的文件，不重新制图或覆盖旧文件。",
    inputSchema: z.strictObject(identity), annotations: change,
  }, args => checked(session, args.library, () => {
    const batch = find(args.batchId);
    requireIdle();
    if (!batch.failure) fail("NOT_RETRYABLE", "该批次没有写入失败的清单。");
    verifyOutputs(batch);
    const saved = finish({ ...batch, run: batch.run + 1 });
    batches.set(batch.batchId, saved);
    return result(report(saved));
  }));
  return async () => {
    for (const batch of batches.values()) batch.controller?.abort();
    await active;
  };
}
