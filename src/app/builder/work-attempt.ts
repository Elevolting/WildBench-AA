import type { WorkSummary } from "../../shared/work-library";

export type WorkAttempt<T> = { commit(): Promise<T>; verify(): Promise<T> };

/** Keep the same promise even after a lost acknowledgement. Verification is always read-only. */
export function singleWrite<T>(commit: () => Promise<T>, verify: () => Promise<T>): WorkAttempt<T> {
  let started: Promise<T> | undefined;
  return { commit: () => started ??= Promise.resolve().then(commit), verify };
}

type DirectoryRow = Pick<WorkSummary, "id" | "version" | "trashed"> & { kind: string };

export function activeWork<T extends DirectoryRow>(rows: readonly T[], id: string, kind: WorkSummary["kind"]) {
  const matches = rows.filter(row => row.id === id);
  const row = matches[0];
  return matches.length === 1 && row.kind === kind && row.trashed === false &&
    Number.isSafeInteger(row.version) && row.version > 0 ? row : undefined;
}
