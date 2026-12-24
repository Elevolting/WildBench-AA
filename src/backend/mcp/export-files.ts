import { createHash, randomUUID } from "node:crypto";
import { closeSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fail, systemCode, workProblem, type Problem } from "./diagnostics";

export interface OutputFile {
  file: string;
  bytes: number;
  sha256: string;
  width?: number;
  height?: number;
}

export interface ExportFolder {
  write: (file: string, bytes: Buffer) => OutputFile;
  verify: (output: OutputFile) => void;
}

export function fileProblem(error: Error): Problem {
  const issue = workProblem(error);
  if (issue) return issue;
  switch (systemCode(error)) {
    case "EEXIST": return { code: "FILE_EXISTS", message: "目标文件已存在，原件未覆盖。" };
    case "ENOSPC":
    case "EDQUOT": return { code: "EXPORT_FULL", message: "导出目录的磁盘空间或配额不足，请释放空间。" };
    case "EACCES":
    case "EPERM":
    case "EROFS": return { code: "EXPORT_DENIED", message: "无法写入导出目录，请检查写入权限和文件系统的硬链接支持。" };
    case "ENOENT":
    case "ENOTDIR": return { code: "EXPORT_DIRECTORY", message: "找不到原导出目录，请核对目录是否被移动。" };
    case "EXDEV":
    case "ENOTSUP":
    case "EOPNOTSUPP": return { code: "EXPORT_LINK", message: "导出目录不支持硬链接，请改用支持硬链接的本地磁盘。" };
    default: return { code: "EXPORT_IO", message: "成品文件读写失败，请核对导出目录、磁盘及文件占用情况。" };
  }
}

function existingDirectory(path: string) {
  const original = lstatSync(path, { bigint: true });
  return () => {
    const check = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (!check?.isDirectory() || check.dev !== original.dev || check.ino !== original.ino || realpathSync.native(path) !== path) {
      fail("EXPORT_DIRECTORY", "导出目录已变化，请核对原目录后再继续。");
    }
  };
}

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Only server-generated names reach this writer. A complete file is linked once, never replaced. */
export function exportDestination(root: string): (folder: string) => ExportFolder {
  const checkRoot = existingDirectory(root);
  return (folder: string) => {
    checkRoot();
    const dir = join(root, folder);
    try { mkdirSync(dir, { mode: 0o700 }); }
    catch (error) {
      if (!(error instanceof Error)) throw error;
      const issue = fileProblem(error);
      if (issue.code === "FILE_EXISTS") fail("BATCH_EXISTS", "批次目录已存在，未改写成品。请核对原清单，或使用新的批次 ID。");
      fail(issue.code, issue.message);
    }
    const checkDirectory = existingDirectory(dir);
    function write(file: string, bytes: Buffer) {
      checkRoot();
      checkDirectory();
      const temp = join(dir, randomUUID() + ".part");
      const fd = openSync(temp, "wx", 0o600);
      try {
        try {
          writeFileSync(fd, bytes);
          fsyncSync(fd);
        } finally { closeSync(fd); }
        checkDirectory();
        linkSync(temp, join(dir, file));
      } finally {
        checkDirectory();
        unlinkSync(temp);
      }
      return { file, bytes: bytes.length, sha256: digest(bytes) };
    }
    function verify(output: OutputFile) {
      checkRoot();
      checkDirectory();
      const path = join(dir, output.file);
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (!stat?.isFile() || stat.size !== output.bytes || digest(readFileSync(path)) !== output.sha256) {
        fail("OUTPUT_CHANGED", "已完成的成品缺失或内容已变，请保留现有文件并用新批次重新导出。");
      }
    }
    return { write, verify };
  };
}
