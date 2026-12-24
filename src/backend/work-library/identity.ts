import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { WorkStore } from "./store";

export const libraryIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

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
  return existingLibraryIdentity(store.rootDirectory);
}

/** Read the existing identity without registering a new library or repairing a missing ID. */
export function existingLibraryIdentity(directory: string) {
  const file = join(directory, "workspace-id");
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) throw Object.assign(new Error("Missing work library identity file."), { code: "MISSING_LIBRARY_ID" });
  if (!stat.isFile()) throw Object.assign(new Error("Invalid work library identity file."), { code: "INVALID_LIBRARY_ID" });
  const id = readFileSync(file, "utf8");
  if (!libraryIdPattern.test(id)) throw Object.assign(new Error("Invalid work library identity."), { code: "INVALID_LIBRARY_ID" });
  return { id, name: basename(directory) };
}
