import type { JsonValue } from "../../shared/document-json";

type EntrySource<T> = {
  prefix: string;
  limit: number;
  decode: (text: string, key: string, raw: string) => T | undefined;
};

/** Scan once, preserve field priority and leave unreadable or replaced records untouched.
 * The field decoder verifies the exact key, canonical encoding and original operation. */
export function readDrafts<T>(sources: readonly EntrySource<T>[], invalid: string, unavailable: string) {
  const groups = sources.map(source => ({ ...source, files: [] as T[], issue: "" }));
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name) continue;
      const group = groups.find(candidate => name.startsWith(candidate.prefix));
      if (!group) continue;
      const raw = localStorage.getItem(name);
      try {
        if (!raw || raw.length > group.limit) throw new RangeError(invalid);
        const pair: JsonValue = JSON.parse(raw);
        if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "number" || typeof pair[1] !== "string") {
          throw new TypeError(invalid);
        }
        const file = group.decode(pair[1], name, raw);
        if (file) group.files.push(file);
      } catch {
        group.issue = invalid;
      }
    }
  } catch {
    return { files: groups.flatMap(group => group.files), issue: unavailable };
  }
  return { files: groups.flatMap(group => group.files), issue: groups.find(group => group.issue)?.issue ?? "" };
}

export function storeNewDraft(name: string, raw: string, message: string) {
  if (localStorage.getItem(name) !== null) throw new Error(message);
  localStorage.setItem(name, raw);
  if (localStorage.getItem(name) !== raw) throw new Error(message);
}
