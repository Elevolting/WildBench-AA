import type { PublicationRecord } from "./matrix-publication-snapshot";
import type { WorkSummary } from "./work-library";
import { checkImageScope, PublicationScopeError } from "./publication-scope";
import { publicationArchive } from "./publication-archive";

export const batchTemplates = { bars: "综合得分", table: "评测覆盖" } as const;
export type BatchTemplate = keyof typeof batchTemplates;
export type BatchStatus = "queued" | "running" | "success" | "failed" | "cancelled";
export const batchLimit = 16;
export const publicationBatchByteLimit = 32 * 1024 * 1024;
const byteLimit = publicationBatchByteLimit;

interface BatchResult {
  file: string;
  png: Uint8Array<ArrayBuffer>;
  sha256: string;
}

export interface BatchJob {
  work: WorkSummary;
  version: number;
  digest: string;
  template: BatchTemplate;
  ordinal: number;
  sourceSlot: number;
  attempts: number;
  status: BatchStatus;
  result?: BatchResult;
  error?: string;
}

export function enqueuePublication(jobs: BatchJob[], work: WorkSummary, record: PublicationRecord, templates: BatchTemplate[]) {
  if (work.id !== record.id || (work.kind !== "matrix" && work.kind !== "ranking") || work.kind !== record.snapshot.kind ||
      work.trashed || !Number.isSafeInteger(record.version) ||
    record.version < 1 || record.version > work.version || !/^[0-9a-f]{64}$/.test(record.digest)) {
    throw new TypeError("发布身份无效。");
  }
  if (jobs.length + templates.length > batchLimit) throw new RangeError("每批最多 16 项。");
  if (!templates.length || new Set(templates).size !== templates.length ||
      templates.some(template => !Object.hasOwn(batchTemplates, template))) throw new TypeError("请选择模板。");
  const same = jobs.filter(job => job.work.id === work.id && job.version === record.version);
  if (same.some(job => job.digest !== record.digest || templates.includes(job.template))) {
    throw new TypeError("队列中已有同一项或摘要变化，请核对版本和模板。");
  }
  // A batch-local source slot distinguishes two works even when their exact
  // public projections match, without putting private work IDs in the ZIP.
  const sourceSlot = jobs.find(job => job.work.id === work.id)?.sourceSlot ??
    new Set(jobs.map(job => job.work.id)).size + 1;
  return jobs.concat(templates.map((template, i): BatchJob => ({
    work: { ...work }, version: record.version, digest: record.digest, template, ordinal: jobs.length + 1 + i,
    sourceSlot, attempts: 0, status: "queued",
  })));
}

async function sha(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}

type QueueItem = Pick<BatchJob, "ordinal" | "status" | "attempts" | "error">;

/** A settled success is immutable. A retry may select exactly one unsuccessful item. */
export async function runPublicationQueue<T extends QueueItem>(input: readonly T[], options: {
  active: () => boolean;
  update: (jobs: T[]) => void;
  execute: (job: T) => Promise<T>;
  onlyOrdinal?: number;
}) {
  const { active, update, onlyOrdinal } = options;
  if (onlyOrdinal !== undefined && (!Number.isSafeInteger(onlyOrdinal) || onlyOrdinal < 1 ||
    input.some(job => job.status === "queued" || job.status === "running") ||
    input.filter(job => job.ordinal === onlyOrdinal).length !== 1 ||
    !input.some(job => job.ordinal === onlyOrdinal && (job.status === "failed" || job.status === "cancelled")))) {
    throw new TypeError("请选择已结束且未成功的单项。");
  }
  const selected = (job: T) => onlyOrdinal === undefined || job.ordinal === onlyOrdinal;
  const jobs = input.map((job): T => !selected(job) || job.status === "success" ? job :
    { ...job, status: "queued", error: undefined });
  update([...jobs]);
  for (const [index, job] of jobs.entries()) {
    if (!selected(job) || job.status === "success") continue;
    if (!active()) break;
    jobs[index] = { ...job, status: "running", attempts: job.attempts + 1 };
    update([...jobs]);
    jobs[index] = await options.execute(jobs[index]);
    if (!active()) break;
    update([...jobs]);
  }
  const settled = jobs.map((job): T => selected(job) && (job.status === "queued" || job.status === "running")
    ? { ...job, status: "cancelled" } : job);
  update(settled);
  return settled;
}

/** Each asynchronous boundary can be the point the dialog or library changed. */
export async function runPublicationBatch(input: BatchJob[], options: {
  active: () => boolean;
  read: (job: BatchJob) => Promise<PublicationRecord>;
  render: (record: PublicationRecord, template: BatchTemplate) => Promise<Blob>;
  update: (jobs: BatchJob[]) => void;
  library: string;
  onlyOrdinal?: number;
}) {
  const { active, read, render, library } = options;
  let used = input.reduce((total, j) => total + (j.result?.png.length ?? 0), 0);
  return runPublicationQueue(input, { ...options, execute: async job => {
    let reason = "未能核对原快照";
    try {
      const record = await read(job);
      if (!active()) return job;
      if (record.library !== library || record.id !== job.work.id || record.version !== job.version ||
          record.snapshot.kind !== job.work.kind || record.digest !== job.digest) throw new Error();
      // Only our own field-position message is safe in the downloaded manifest;
      // never forward errors thrown by the reader, rasterizer or host.
      try {
        checkImageScope(record, "batch");
      } catch (error) {
        if (error instanceof PublicationScopeError) reason = error.message;
        throw error;
      }
      reason = "图片生成失败，请检查尺寸或稍后重试";
      const blob = await render(record, job.template);
      if (!active()) return job;
      if (blob.type !== "image/png" || !blob.size) throw new Error();
      if (used + blob.size > byteLimit) {
        reason = "本批 PNG 已超 32 MiB，请拆分批次";
        throw new Error();
      }
      const png = new Uint8Array(await blob.arrayBuffer());
      if (!active()) return job;
      if (png.length < 24 || ![137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => png[i] === n)) throw new Error();
      const sha256 = await sha(png);
      if (!active()) return job;
      const file = String(job.ordinal).padStart(2, "0") + "-v" + job.version + "-" + job.template +
        "-" + job.digest.slice(0, 12) + ".png";
      used += png.length;
      return { ...job, status: "success", result: { file, sha256, png } };
    } catch {
      return active() ? { ...job, status: "failed", error: reason } : job;
    }
  } });
}

export async function exportPublicationBatch(jobs: BatchJob[]) {
  if (!jobs.length || jobs.some(job => job.status === "queued" || job.status === "running")) throw new Error("任务尚未完成。");
  const batchId = crypto.randomUUID();
  const rows = jobs.map(({ ordinal, sourceSlot, template, version, digest, status, attempts, error, result }) =>
    ({ ordinal, sourceSlot, template, version, digest, status, attempts, error: error ?? null, file: result?.file ?? null,
      bytes: result?.png.length ?? null, sha256: result?.sha256 ?? null }));
  const manifest = JSON.stringify({ schema: 1, batchId, jobs: rows }, null, 2) + "\n";
  const files: [string, string | Uint8Array][] = [["manifest.json", manifest]];
  const sums = [await sha(new TextEncoder().encode(manifest)) + "  manifest.json"];
  for (const { status, result } of jobs) {
    if (status !== "success") continue;
    if (!result || await sha(result.png) !== result.sha256) throw new Error("图片校验失败。");
    files.push([result.file, result.png]);
    sums.push(result.sha256 + "  " + result.file);
  }
  files.push(["SHA256SUMS", sums.join("\n") + "\n"]);
  return { name: "batch-" + batchId + ".zip", bytes: publicationArchive(files, byteLimit + 65536) };
}
