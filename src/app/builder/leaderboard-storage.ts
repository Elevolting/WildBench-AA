import { readDataset, type RankingDataset } from "../../shared/ranking";
import { parseLeaderboardStore, readableLeaderboards, type LeaderboardStoreState } from "./leaderboard-store";
import { preserveLeaderboard } from "./_leaderboards/leaderboard-archive";
import { withStorageLock, type StorageWrite } from "./storage-revision";

export const LEADERBOARD_STORAGE_KEY = "aa-builder-leaderboards-v2";
const TAB_BOARD_KEY = "aa-builder-active-leaderboard";

let cachedRaw: string | null = null;
let cachedState: LeaderboardStoreState | undefined;
const listeners = new Set<() => void>();

export function subscribeLeaderboardStore(listener: () => void): () => void {
  function onStorage(event: StorageEvent) {
    if (event.key === LEADERBOARD_STORAGE_KEY || event.key === TAB_BOARD_KEY || event.key === null) listener();
  }
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function loadLeaderboardStore(example: RankingDataset, nowIso: string): LeaderboardStoreState {
  try {
    const raw = window.localStorage.getItem(LEADERBOARD_STORAGE_KEY);
    const tabId = window.sessionStorage.getItem(TAB_BOARD_KEY);
    if (cachedState && !cachedState.readError && raw === cachedRaw && tabId === cachedState.activeId) return cachedState;
    const shared = parseLeaderboardStore(example, nowIso, raw);
    const activeId = tabId && shared.boards.some(board => board.id === tabId) ? tabId : shared.activeId;
    if (tabId !== activeId) window.sessionStorage.setItem(TAB_BOARD_KEY, activeId);
    cachedRaw = raw;
    cachedState = { ...shared, activeId };
  } catch (issue) {
    const detail = issue instanceof Error ? issue.message : String(issue);
    const readError = `无法读取本地榜单，当前无法保存。请检查浏览器存储权限。 ${detail}`;
    if (cachedState?.readError !== readError) {
      cachedState = { ...(cachedState ?? parseLeaderboardStore(example, nowIso, null)), readError };
    }
  }
  return cachedState;
}

function assertLeaderboardWritable(state: LeaderboardStoreState): void {
  if (state.readError) throw new Error(state.readError);
  if (state.recovery) throw new Error("本地榜单无法完整读取，已暂停保存。请先处理榜单恢复提示。");
}

function notifyLeaderboardSubscribers(): void {
  listeners.forEach((listener) => listener());
}

async function saveLeaderboardStore(previous: LeaderboardStoreState, state: LeaderboardStoreState, write: StorageWrite): Promise<void> {
  if (!state.boards.some(board => board.id === state.activeId)) throw new Error("所选榜单已删除，请重新选择。");
  const switching = state.activeId !== previous.activeId;
  // Selection belongs to the tab. Keep cachedRaw paired with the last shared write.
  if (switching && previous.boards === state.boards && !previous.recovery && !state.recovery) {
    window.sessionStorage.setItem(TAB_BOARD_KEY, state.activeId);
    cachedState = state;
    return;
  }
  const validated = new Set(previous.boards.map(board => board.dataset));
  for (const board of state.boards) {
    if (!validated.has(board.dataset)) readDataset(JSON.stringify(board.dataset));
  }
  const raw = JSON.stringify(state);
  try {
    await write(raw, () => {
      if (switching) window.sessionStorage.setItem(TAB_BOARD_KEY, state.activeId);
    });
  } catch (issue) {
    if (switching) window.sessionStorage.setItem(TAB_BOARD_KEY, previous.activeId);
    if (issue instanceof DOMException && issue.name === "QuotaExceededError") {
      throw new Error("浏览器存储空间不足，原榜单未改动。请先下载未保存稿，腾出本站存储空间后重试。", { cause: issue });
    }
    throw issue;
  }
  cachedRaw = raw;
  cachedState = state;
}

export async function restoreReadableLeaderboards(example: RankingDataset, expectedRaw: string): Promise<void> {
  await withStorageLock(LEADERBOARD_STORAGE_KEY, async (raw, write) => {
    if (raw !== expectedRaw) throw new Error("原件已变化，请重新核对后恢复。");
    const current = loadLeaderboardStore(example, "");
    const restored = readableLeaderboards(current, expectedRaw);
    preserveLeaderboard(expectedRaw);
    if (window.localStorage.getItem(LEADERBOARD_STORAGE_KEY) !== expectedRaw) {
      throw new Error("保全期间榜单已变化，请核对最新内容后再恢复。");
    }
    await saveLeaderboardStore(current, restored, write);
  });
  notifyLeaderboardSubscribers();
}

export async function updateLeaderboardStore(
  example: RankingDataset,
  updater: (previous: LeaderboardStoreState) => LeaderboardStoreState,
): Promise<LeaderboardStoreState> {
  const result = await withStorageLock(LEADERBOARD_STORAGE_KEY, async (_raw, write) => {
    const current = loadLeaderboardStore(example, "");
    assertLeaderboardWritable(current);
    const next = updater(current);
    if (next !== current) await saveLeaderboardStore(current, next, write);
    return { next, changed: next !== current };
  });
  // Rendering subscribers cannot block another tab from acquiring the write lock.
  if (result.changed) notifyLeaderboardSubscribers();
  return result.next;
}

export interface LeaderboardStorage {
  subscribe: typeof subscribeLeaderboardStore;
  load: typeof loadLeaderboardStore;
  update: typeof updateLeaderboardStore;
}

export const browserLeaderboards: LeaderboardStorage = {
  subscribe: subscribeLeaderboardStore,
  load: loadLeaderboardStore,
  update: updateLeaderboardStore,
};
