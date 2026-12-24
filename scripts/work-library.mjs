import { WorkStore, restore, recoverIndex } from "../build/api/backend/work-library/store.js";

const [command, source, target, ...extra] = process.argv.slice(2);
if (command === "backup" && source && !extra.length) {
  const store = new WorkStore(source, { create: false });
  try { console.log(store.backup(target)); } finally { store.close(); }
} else if (command === "restore" && source && target && !extra.length) {
  try {
    restore(source, target);
    console.log(target);
  } catch (error) {
    const advice = error.restoreReason ? error.message
      : error.message.startsWith("PENDING_JOURNAL:") ? "PENDING_JOURNAL: 检测到 SQLite 伴生文件。请停止服务并完整保留所有文件，不要删除日志；改用核验过的独立备份。"
      : error.code === "EEXIST" ? "RESTORE_TARGET_EXISTS: 目标已存在，未覆盖。请另选新目录。"
      : error.code === "INVALID" || [11, 26].includes(error.errcode) ? "BACKUP_INVALID: 备份未通过工作库完整性检查。请保留原件并改用其他已验证备份。"
      : "RESTORE_IO: 无法完成恢复。请核对路径、访问权限及可用空间，保留原件并另选新目录重试。";
    console.error(advice);
    process.exitCode = 1;
  }
} else if (command === "recover-index" && source && target && !extra.length) {
  try {
    const entries = recoverIndex(source, target);
    console.log(JSON.stringify({
      target, repaired: entries.length, entries,
      note: "原库未改。请先核对新副本。缺行的最近访问时间无法恢复；目录时间按正文或占位值重建，回收站状态按最新操作回执判定。",
    }));
  } catch (error) {
    if (!error.restoreReason) throw error;
    console.error(error.restoreReason + ": 工作库文件不完整或格式不受支持，不能只重建索引。请保留原件，另用完整备份恢复到新目录。");
    process.exitCode = 1;
  }
} else {
  throw new Error("Use backup /absolute/existing-library [/absolute/backup-folder] or restore /absolute/backup.sqlite /absolute/new-directory or recover-index /absolute/stopped-library /absolute/new-directory");
}
