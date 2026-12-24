import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { existingLibraryIdentity, libraryIdPattern } from "../work-library/identity";
import { WorkStore } from "../work-library/store";
import { validId } from "../../shared/work-library";
import { z } from "zod";
import type { References } from "./catalog";
import { fail } from "./diagnostics";

export const libraryId = z.string().regex(libraryIdPattern);
export const workId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export const version = z.int().positive();
export const target = { library: libraryId, id: workId };
export const pin = { ...target, version };
export type Target = { library: string; id: string };
export type Pin = Target & { version: number };

function directory(path: string | undefined, option: "--library" | "--export-dir") {
  if (!path || !isAbsolute(path)) fail("DIRECTORY", option + " 需要现有目录的绝对路径。");
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) fail("DIRECTORY_MISSING", option + " 指定的目录不存在。请核实路径或重新选择目录。");
  if (!stat.isDirectory()) fail("DIRECTORY", option + " 需指向实际目录，不能是文件或符号链接。");
  return realpathSync.native(path);
}

function inside(parent: string, child: string) {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep);
}

function scope(items: string[] | undefined) {
  if (items?.some(item => !validId(item))) fail("BAD_ID", "请用作品中心的作品 ID 指定授权范围。");
  return new Set(items);
}

function launchOptions(args: string[]) {
  const { values, tokens } = parseArgs({ args, tokens: true, options: {
    library: { type: "string" }, id: { type: "string" },
    edit: { type: "string", multiple: true }, "create-from": { type: "string", multiple: true },
    "export-dir": { type: "string" }, browser: { type: "string" }, "approval-seconds": { type: "string" },
  } });
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option" || token.name === "edit" || token.name === "create-from") continue;
    if (seen.has(token.name)) fail("DUPLICATE_OPTION", "重复传入 --" + token.name + "，请只保留一个值。");
    seen.add(token.name);
  }
  const root = directory(values.library, "--library");
  const library = values.id;
  if (!library || !libraryIdPattern.test(library)) fail("BAD_LIBRARY_ID", "--id 需要 workspace-id 中的完整库 ID，请与工作台核对。");
  const edit = scope(values.edit), create = scope(values["create-from"]);
  const seconds = values["approval-seconds"] ?? "300";
  if (!/^[1-9]\d{0,2}$/.test(seconds) || Number(seconds) > 900) fail("APPROVAL_SECONDS", "--approval-seconds 需要 1 到 900 的整数秒数。");
  const output = values["export-dir"] === undefined ? null : directory(values["export-dir"], "--export-dir");
  if (output && (inside(root, output) || inside(output, root))) fail("DIRECTORY", "导出目录须与工作库分开。");
  const browser = z.enum(["msedge", "chrome", "chromium"]).nullable().safeParse(values.browser ?? null);
  if (!browser.success) fail("BROWSER_OPTION", "--browser 仅支持 msedge、chrome 或 chromium。");
  if (!output && browser.data) fail("DIRECTORY", "使用 --browser 时需同时指定 --export-dir。");
  return { root, library, edit, create, output, browser: browser.data, ttl: Number(seconds) * 1000 };
}

export function openSession(args: string[], refs: References, version: string) {
  const { root, library, edit, create, output, browser, ttl } = launchOptions(args);
  const file = join(root, "workspace.sqlite");
  const original = lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!original?.isFile()) fail("MISSING_LIBRARY", "所选目录缺少有效的 workspace.sqlite，请指向已有工作库。");
  const { ino, dev } = original;
  function check(requested: string) {
    const current = lstatSync(file, { bigint: true, throwIfNoEntry: false });
    if (requested !== library || !current?.isFile() || existingLibraryIdentity(root).id !== library ||
        current.ino !== ino || current.dev !== dev || realpathSync.native(root) !== root) {
      fail("WRONG_LIBRARY", "库标识或文件不匹配，请重新核对工作库。");
    }
  }
  check(library);
  const store = new WorkStore(root, { access: "read-only" });
  function list() {
    const hidden = store.unscopedPairedSummaries(library);
    return store.directory().filter(item => !item.trashed && item.kind !== "asset" &&
      store.canListDirectoryItem(item.id, library, hidden));
  }
  function find(id: string) {
    const head = store.visibleWorkHead(id, library);
    if (!head || head.kind === "asset") return;
    return { id, kind: head.kind, version: head.version };
  }
  function work(id: string) {
    return find(id) ?? fail("WORK_NOT_FOUND", "本库没有这份可用的作品。请核对作品 ID 和回收站状态。");
  }
  function revision({ id, version }: Pin) {
    const item = work(id);
    const saved = store.revision(id, version);
    if (!saved || (saved.body.kind ?? "ranking") !== item.kind) fail("VERSION_NOT_FOUND", "作品没有指定版本。");
    return saved;
  }
  try {
    for (const id of new Set([...edit, ...create])) {
      if (work(id).kind === "chart" && create.has(id)) fail("NO_BOARD", "制图来源须为已保存的单榜或矩阵。");
    }
    check(library);
  } catch (error) {
    store.close();
    throw error;
  }
  return { store, library, edit, create, output, browser, ttl, check, list, find, work, revision, refs, version };
}

export type Session = ReturnType<typeof openSession>;
