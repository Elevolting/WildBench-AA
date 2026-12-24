import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Page } from "playwright-core";
import { createServerApp } from "../server";
import { normalizeDocument } from "../../shared/work-items";
import { readMatrixFile } from "../../shared/matrix-document";
import { readPngHeader } from "../../shared/png-header";
import type { Session } from "./access";
import { fail, logProblem, type Problem } from "./diagnostics";

const origin = "http://127.0.0.1";

export async function launchRenderer(channel: NonNullable<Session["browser"]>) {
  const { chromium, errors } = await import("playwright-core");
  try {
    return await chromium.launch({ channel, headless: true, timeout: 15000 });
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    if (error instanceof errors.TimeoutError) fail("BROWSER_TIMEOUT", channel + " 在 15 秒内未启动。请检查浏览器进程及临时目录。");
    fail("BROWSER_LAUNCH", "无法启动 " + channel + "。请确认该浏览器已安装且可运行，或改用本机已有的 --browser 选项。");
  }
}

async function download(page: Page, selector: string) {
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 25000 }), page.locator(selector).click()]);
  return readFile(await file.path());
}

async function startRenderer(session: Session, signal: AbortSignal) {
  if (!session.browser) fail("BROWSER", "启动时需要指定制图浏览器。");
  const root = join(__dirname, "../../..");
  const buildId = (await readFile(join(root, ".next/BUILD_ID"), "utf8")).trim();
  const app = createServerApp({ version: session.version, buildId }, join(root, "web"));
  signal.throwIfAborted();
  const browser = await launchRenderer(session.browser);
  return { app, browser };
}

type Renderer = Awaited<ReturnType<typeof startRenderer>>;
type PlotKind = "chart" | "matrix";

/** Jobs run sequentially. Share one browser per run, never a profile, page or library connection. */
export function createBatchRenderer(session: Session, signal: AbortSignal) {
  let engine: Renderer | undefined;
  let closing: Promise<Problem | undefined> | undefined;

  function stop() {
    if (!engine || closing) return;
    closing = engine.browser.close().then(() => undefined, (cause: Error) => {
      const issue = { code: "BROWSER_CLOSE", message: "制图浏览器未能正常关闭，请检查本次批处理进程。" };
      logProblem("mcp.export.browser.close", cause, issue);
      return issue;
    });
  }
  signal.addEventListener("abort", stop, { once: true });

  async function render(kind: PlotKind, document: string) {
    signal.throwIfAborted();
    engine ??= await startRenderer(session, signal);
    signal.throwIfAborted();
    if (!engine.browser.isConnected()) fail("BROWSER_CLOSED", "制图浏览器已退出，请在批次结束后重试此项。");
    return chartPng(engine, kind, document);
  }

  async function close() {
    signal.removeEventListener("abort", stop);
    stop();
    return closing;
  }
  return { render, close };
}

export type BatchRenderer = ReturnType<typeof createBatchRenderer>;

/** Route only packaged assets in-process. All browsing data and downloads belong to this page. */
async function chartPng({ app, browser }: Renderer, kind: PlotKind, document: string) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1,
    serviceWorkers: "block", reducedMotion: "reduce", acceptDownloads: true });
  page.setDefaultTimeout(10000);
  try {
    await page.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin || request.method() !== "GET") return route.abort("blockedbyclient");
      const response = await app.request(url.href);
      const type = response.headers.get("content-type") ?? "application/octet-stream";
      await route.fulfill({ status: response.status, contentType: type, body: Buffer.from(await response.arrayBuffer()) });
    });
    const matrix = kind === "matrix";
    await page.goto(origin + (matrix ? "/builder/studio" : "/builder/charts"), { waitUntil: "load", timeout: 15000 });
    if (matrix) await page.locator("#studio-mode-matrix").click();
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"), page.locator(matrix ? "#studio-matrix-import-project" : "#library-import").click(),
    ]);
    await chooser.setFiles({ name: "snapshot.json", mimeType: "application/json", buffer: Buffer.from(document) });
    if (matrix) {
      await page.locator("#studio-matrix-import-copy").click();
      await page.locator("#studio-matrix-import-preview").waitFor({ state: "hidden" });
    } else await page.locator("#library-custom-status").waitFor();
    // The normal JSON download proves which complete document is on the canvas.
    const proof = await download(page, matrix ? "#studio-matrix-export-project" : "#library-export");
    const actual = proof.toString("utf8");
    if (matrix) {
      const expected = readMatrixFile(document), visible = readMatrixFile(actual);
      // The isolated browser resolves built-in marks into a local artwork list on export.
      if (!isDeepStrictEqual({ ...visible, artwork: expected.artwork }, expected)) {
        fail("CANVAS_MISMATCH", "矩阵画布与原快照的名单、数据或外观不一致。");
      }
    } else if (normalizeDocument("chart", actual) !== document) fail("CANVAS_MISMATCH", "当前画布与指定图表版本不符。");
    const png = await download(page, matrix ? "#studio-matrix-export-png" : "#library-png");
    if (png.length < 33) fail("INVALID_PNG", "下载的图像缺少完整的 PNG 头块。");
    try {
      return { bytes: png, dimensions: readPngHeader(png) };
    } catch (issue) {
      if (!(issue instanceof TypeError || issue instanceof RangeError)) throw issue;
      fail("INVALID_PNG", issue.message);
    }
  } finally {
    await page.close();
  }
}
