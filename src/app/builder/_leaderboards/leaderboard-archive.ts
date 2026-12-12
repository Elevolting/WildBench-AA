const prefix = "aa-builder-leaderboards-preserved-v2:";
const archiveChanged = "wildbench-leaderboard-archive";

interface ArchiveIndex {
  keys: readonly string[];
  error: string;
}

const empty: ArchiveIndex = { keys: [], error: "" };
let cached = empty;

function isArchiveKey(key: string): boolean {
  return key.startsWith(prefix) && /^\d{13}-[a-f\d-]{36}$/.test(key.slice(prefix.length));
}

function keysIn(storage: Storage): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key && isArchiveKey(key)) keys.push(key);
  }
  return keys.sort().reverse();
}

export function archiveDate(key: string): Date {
  return new Date(Number(key.slice(prefix.length, prefix.length + 13)));
}

export function readPreservedLeaderboard(key: string): string {
  if (!isArchiveKey(key)) throw new TypeError("榜单保全记录的编号无效。");
  const raw = window.localStorage.getItem(key);
  if (raw === null) throw new Error("找不到这份榜单原件，请核对当前浏览器的站点数据。");
  return raw;
}

/** Called under the leaderboard lock. A failed readback always leaves the active store unchanged. */
export function preserveLeaderboard(raw: string): void {
  const storage = window.localStorage;
  if (keysIn(storage).some(key => readPreservedLeaderboard(key) === raw)) return;
  const key = `${prefix}${Date.now()}-${crypto.randomUUID()}`;
  if (storage.getItem(key) !== null) throw new Error("保全编号已存在，请重试。现有原件未改动。");
  try {
    storage.setItem(key, raw);
  } catch (issue) {
    if (issue instanceof DOMException && issue.name === "QuotaExceededError") {
      throw new Error("浏览器空间不足，无法保全原件。现有榜单未改动。请先下载原件，腾出本站存储空间后重试。", { cause: issue });
    }
    throw issue;
  }
  if (readPreservedLeaderboard(key) !== raw) throw new Error("原件回读与原文不一致，已停止恢复，现有榜单未改动。");
  window.dispatchEvent(new Event(archiveChanged));
}

export function subscribeArchivedLeaderboards(listener: () => void): () => void {
  function onStorage(event: StorageEvent) {
    if (event.key === null || isArchiveKey(event.key)) listener();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(archiveChanged, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(archiveChanged, listener);
  };
}

export function serverArchiveIndex(): ArchiveIndex {
  return empty;
}

export function leaderboardArchiveIndex(): ArchiveIndex {
  try {
    const keys = keysIn(window.localStorage);
    if (cached.error || cached.keys.length !== keys.length || keys.some((key, index) => cached.keys[index] !== key)) {
      cached = { keys, error: "" };
    }
  } catch (issue) {
    const error = `无法列出榜单原件，请检查站点存储权限。${issue instanceof Error ? issue.message : String(issue)}`;
    if (cached.error !== error) cached = { keys: [], error };
  }
  return cached;
}
