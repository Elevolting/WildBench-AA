const databaseName = "wildbench-storage-revisions";
const storeName = "receipts";

export interface StorageReceipt {
  id: string;
  issuedAt: number;
  digest: string | null;
}

function receiptError(operation: string, cause: DOMException | null): Error {
  const detail = cause ? `${cause.name} ${cause.message}`.trim() : "浏览器中断了事务";
  const advice = cause?.name === "QuotaExceededError"
    ? "浏览器空间不足，请先保留草稿，腾出本站存储空间后重试。"
    : "请保留草稿，检查本站存储权限后重试。";
  return new Error(`${operation}本地保存凭证失败。${advice}（${detail}）`, { cause });
}

export async function storageDigest(raw: string | null): Promise<string | null> {
  return raw === null ? null : textDigest(raw);
}

export async function textDigest(raw: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function openReceipts(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(receiptError("打开", request.error));
    request.onsuccess = () => resolve(request.result);
  });
}

function isReceipt(value: unknown): value is StorageReceipt {
  return value !== null && typeof value === "object" &&
    "id" in value && typeof value.id === "string" && value.id.length > 0 &&
    "issuedAt" in value && typeof value.issuedAt === "number" && Number.isFinite(value.issuedAt) &&
    "digest" in value && (value.digest === null || (typeof value.digest === "string" && /^[0-9a-f]{64}$/.test(value.digest)));
}

export function readReceipt(database: IDBDatabase, key: string): Promise<StorageReceipt | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).get(key);
    transaction.onabort = () => reject(receiptError("读取", transaction.error));
    transaction.oncomplete = () => {
      const value: unknown = request.result;
      if (value === undefined || isReceipt(value)) resolve(value);
      else reject(new TypeError(`「${key}」的本地保存凭证损坏。请保留原件，暂勿继续编辑。`));
    };
  });
}

export function storeReceipt(database: IDBDatabase, key: string, receipt: StorageReceipt | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(receiptError("更新", transaction.error));
    const store = transaction.objectStore(storeName);
    if (receipt) store.put(receipt, key);
    else store.delete(key);
  });
}
