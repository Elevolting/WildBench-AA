import { WorkStore, restore } from "../build/api/backend/work-library/store.js";

const [command, source, target, ...extra] = process.argv.slice(2);
if (command === "backup" && source && !extra.length) {
  const store = new WorkStore(source, { create: false });
  try { console.log(store.backup(target)); } finally { store.close(); }
} else if (command === "restore" && source && target && !extra.length) {
  restore(source, target);
  console.log(target);
} else {
  throw new Error("Use backup /absolute/existing-library [/absolute/backup-folder] or restore /absolute/backup.sqlite /absolute/new-directory");
}
