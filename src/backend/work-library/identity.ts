import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { WorkStore } from "./store";

// Deliberately not part of backups: a restored copy is a different destination.
// A stale browser must explicitly rejoin it, even if every work ID still matches.
export function libraryIdentity(store: WorkStore) {
  const file = join(store.rootDirectory, "workspace-id");
  if (!lstatSync(file, { throwIfNoEntry: false })) {
    try { writeFileSync(file, randomUUID(), { flag: "wx", mode: 0o600 }); }
    catch (issue) {
      if ((issue as NodeJS.ErrnoException).code !== "EEXIST") throw issue;
    }
  }
  if (!lstatSync(file).isFile()) throw new Error("Invalid work library identity file.");
  const id = readFileSync(file, "utf8");
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw new Error("Invalid work library identity.");
  return { id, name: basename(store.rootDirectory) };
}
