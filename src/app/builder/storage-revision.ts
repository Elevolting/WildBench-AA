import { openReceipts, readReceipt, storageDigest, storeReceipt, type StorageReceipt } from "./storage-receipts";

export type StorageWrite = (next: string | null, beforeCommit?: () => void) => Promise<void>;
type StorageAction<T> = (current: string | null, write: StorageWrite) => Promise<T>;
interface Mismatch {
  receipt: StorageReceipt;
  raw: string | null;
}

export class StorageRevisionConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageRevisionConflict";
  }
}

function checkOriginal(key: string, raw: string | null): void {
  if (window.localStorage.getItem(key) !== raw) {
    throw new StorageRevisionConflict("核对期间本机记录已变化，本次未保存。请核对最新内容后重试。");
  }
}

async function writeVerified(
  database: IDBDatabase, key: string, current: string | null, previous: StorageReceipt | undefined, next: string | null,
  beforeCommit: (() => void) | undefined,
): Promise<void> {
  const digest = await storageDigest(next);
  checkOriginal(key, current);
  // Commit the target digest first. A crash between the stores must block stale readers.
  await storeReceipt(database, key, { id: crypto.randomUUID(), issuedAt: Date.now(), digest });
  try {
    checkOriginal(key, current);
    beforeCommit?.();
    if (next === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, next);
  } catch (error) {
    await storeReceipt(database, key, previous);
    throw error;
  }
}

async function attempt<T>(key: string, action: StorageAction<T>, approved: Mismatch | undefined): Promise<{ value: T } | Mismatch> {
  const database = await openReceipts();
  try {
    const receipt = await readReceipt(database, key);
    const raw = window.localStorage.getItem(key);
    if (approved) {
      if (approved.raw !== raw || approved.receipt.id !== receipt?.id) {
        throw new StorageRevisionConflict("确认期间其他标签页已更新记录，本次未保存。请重新核对。");
      }
    } else if (receipt && await storageDigest(raw) !== receipt.digest) {
      return { receipt, raw };
    }
    checkOriginal(key, raw);
    const value = await action(raw, (next, beforeCommit) => writeVerified(database, key, raw, receipt, next, beforeCommit));
    return { value };
  } finally {
    database.close();
  }
}

function waitForChange(key: string, raw: string | null, timeout: number): Promise<void> {
  return new Promise((resolve, reject) => {
    function finish() {
      window.clearTimeout(timer);
      window.removeEventListener("storage", changed);
      resolve();
    }
    function changed(event: StorageEvent) {
      if (event.key === key || event.key === null) finish();
    }
    const timer = window.setTimeout(finish, timeout);
    window.addEventListener("storage", changed);
    try {
      if (window.localStorage.getItem(key) !== raw) finish();
    } catch (error) {
      window.clearTimeout(timer);
      window.removeEventListener("storage", changed);
      reject(error);
    }
  });
}

function confirmOriginal(key: string, mismatch: Mismatch): void {
  const navigation = performance.getEntriesByType("navigation")[0];
  if (!(navigation instanceof PerformanceNavigationTiming) || navigation.type !== "reload" ||
      mismatch.receipt.issuedAt >= performance.timeOrigin) {
    throw new StorageRevisionConflict("本页尚未同步到上次保存的记录，本次未保存。请先保留草稿，核对其他标签页，刷新后重试。");
  }
  const object = key === "aa-builder-leaderboards-v2" ? "本机全部单榜" :
    key.startsWith("aa-builder-matrix-v2") ? "当前矩阵作品" :
      key === "aa-builder-custom-providers-v1" ? "本机厂商图标库" : "本机自定义模型库";
  const source = mismatch.raw === null ? "本页当前没有记录" : "本页当前记录可能缺少其他标签页的修改";
  if (!window.confirm(`${object}（${key}）与上次保存凭证不一致。${source}。\n请先核对其他标签页并保留需要的副本。确认以本页记录为准继续本次操作吗？取消将保留原件和本次草稿。`)) {
    throw new StorageRevisionConflict("已取消核对，本次未保存。请保留草稿并确认本机记录。");
  }
}

// A suspended renderer can retain a granted lock. Cancel only the waiting request, never a write in progress.
async function requestWrite<T>(key: string, action: StorageAction<T>, approved: Mismatch | undefined) {
  const waiting = new AbortController();
  const timer = window.setTimeout(() => {
    waiting.abort(new StorageRevisionConflict(
      "等待本机写入已超过 5 秒，本次未保存。请保留当前输入，切回其他标签页确认保存进度后重试。",
    ));
  }, 5000);
  try {
    return await navigator.locks.request(key, { signal: waiting.signal }, () => {
      window.clearTimeout(timer);
      return attempt(key, action, approved);
    });
  } finally {
    window.clearTimeout(timer);
  }
}

/** Web Locks serialize writers, but a different renderer may still see an older localStorage snapshot. */
export async function withStorageLock<T>(key: string, action: StorageAction<T>): Promise<T> {
  if (!navigator.locks) throw new Error("浏览器未提供写入锁。请通过 localhost 或 HTTPS 打开工作台。");
  let approved: Mismatch | undefined;
  let deadline: number | undefined;
  for (;;) {
    const result = await requestWrite(key, action, approved);
    if ("value" in result) return result.value;
    // Neither a slow renderer nor an open confirmation dialog should hold the shared lock.
    deadline ??= performance.now() + 900;
    const remaining = deadline - performance.now();
    if (remaining > 0) {
      await waitForChange(key, result.raw, remaining);
    } else {
      confirmOriginal(key, result);
      approved = result;
    }
  }
}
