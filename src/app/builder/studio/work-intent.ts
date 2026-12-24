import { apiPrefix } from "../../../shared/import-api";
import { itemsRoute, type Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { joinedHeaders, pinWorkDestination } from "../work-session-headers";
import { WorkConflict } from "./work-conflict";

interface IntentScope<I> {
  library: string;
  key: string;
  prior: I | undefined;
  read: () => I | undefined;
  verify: () => void;
  changed: string;
  storage: string;
  unsupported: string;
}

export type IntentOperation<I, T> = (check: () => void, stage: (intent: I) => void) => Promise<T>;

type CreatedKind = "chart" | "asset";
type CreatedOperation = { id: string; operationId: string; digest: string };

export async function creationReceipt(id: string, operationId: string, kind: CreatedKind) {
  const receiptKind = kind === "asset" ? "studio-asset" : "chart";
  const response = await fetch(apiPrefix + itemsRoute + "/" + id + "/receipt", {
    headers: { ...joinedHeaders(), "X-WildBench-Receipt-Kind": receiptKind, "X-WildBench-Operation": operationId },
    cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  const result: { version: number; acceptedVersion: number | null } = await response.json();
  return response.ok && result?.version === 1 && result.acceptedVersion === 1;
}

/** Only an absent detail can return null. Trash, a later head and a missing receipt are conflicts. */
export async function inspectCreatedItem(intent: CreatedOperation, kind: CreatedKind,
    digest: (body: Item["body"]) => Promise<string>, check: () => void, mismatch: string): Promise<Item | null> {
  check();
  const response = await fetch(apiPrefix + itemsRoute + "/" + intent.id,
    { headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(8000) });
  const item: Item & { error?: string } = await response.json();
  check();
  if (response.status === 404 && item?.error === "NOT_FOUND") return null;
  if (!response.ok) throw new Error(`核对作品 ${intent.id} 失败（HTTP ${response.status}，${item?.error ?? response.statusText}）。`);
  if (item?.id !== intent.id || item.version !== 1 || item.body?.id !== intent.id || item.body.kind !== kind ||
      typeof item.body.document !== "string" || await digest(item.body) !== intent.digest) throw new WorkConflict(mismatch);
  check();
  const confirmed = await creationReceipt(intent.id, intent.operationId, kind);
  check();
  if (!confirmed) throw new WorkConflict(mismatch);
  return item;
}

/** Pin the visit before requesting the lock. Keep the exact marker until adoption or explicit dismissal. */
export async function withWorkIntent<I extends { library: string }, T>(
  scope: IntentScope<I>, run: IntentOperation<I, T>,
): Promise<T> {
  const { library, key, prior, read, verify, changed, storage } = scope;
  if (!validId(library) || (prior && prior.library !== library)) throw new WorkConflict(changed);
  if (!navigator.locks) throw new WorkConflict(scope.unsupported);
  const current = pinWorkDestination(library);
  let expected = JSON.stringify(prior);
  return navigator.locks.request(key, { ifAvailable: true }, async lock => {
    function check() {
      verify();
      if (!lock || !current() || JSON.stringify(read()) !== expected) throw new WorkConflict(changed);
    }
    function stage(intent: I) {
      check();
      if (expected !== undefined || intent.library !== library) throw new WorkConflict(changed);
      const serialized = JSON.stringify(intent);
      try { localStorage.setItem(key, serialized); }
      catch (cause) { throw new WorkConflict(storage, { cause }); }
      expected = serialized;
      check();
    }
    check();
    const result = await run(check, stage);
    check();
    let remaining: string | null;
    try {
      localStorage.removeItem(key);
      remaining = localStorage.getItem(key);
    } catch (cause) { throw new WorkConflict(storage, { cause }); }
    if (remaining !== null) throw new WorkConflict(storage);
    return result;
  });
}
