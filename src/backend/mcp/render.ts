import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Page } from "playwright-core";
import { createServerApp } from "../server";
import { normalizeDocument } from "../../shared/work-items";
import { readMatrixFile } from "../../shared/matrix-document";
import type { Session } from "./access";
import { fail } from "./diagnostics";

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

/** Route only packaged assets in-process. No listener, desktop profile or work-library request is needed. */
export async function chartPng(session: Session, kind: "chart" | "matrix", document: string, signal: AbortSignal) {
  if (!session.browser) fail("BROWSER", "启动时需要指定制图浏览器。");
  const root = join(__dirname, "../../..");
  const buildId = (await readFile(join(root, ".next/BUILD_ID"), "utf8")).trim();
  const app = createServerApp({ version: session.version, buildId }, join(root, "web"));
  signal.throwIfAborted();
  const browser = await launchRenderer(session.browser);
  const abort = () => { void browser.close(); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1,
      serviceWorkers: "block", reducedMotion: "reduce", acceptDownloads: true });
    page.setDefaultTimeout(10000);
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
    if (png.length < 32 || png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
        !png.readUInt32BE(16) || !png.readUInt32BE(20)) fail("INVALID_PNG", "没有生成完整的 PNG 文件。");
    return png;
  } finally {
    signal.removeEventListener("abort", abort);
    await browser.close();
  }
}
