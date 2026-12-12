import { readDataset, type RankingDataset } from "../../shared/ranking";
import { parseLeaderboardStore, type LeaderboardStoreState } from "./leaderboard-store";

export const LEADERBOARD_STORAGE_KEY = "aa-builder-leaderboards-v2";
const TAB_BOARD_KEY = "aa-builder-active-leaderboard";

let cachedRaw: string | null = null;
let cachedState: LeaderboardStoreState | undefined;
const listeners = new Set<() => void>();

export function subscribeLeaderboardStore(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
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
  if (state.recovery) throw new Error(`请先下载无法完整读取的原始榜单草稿。 ${state.recovery.reason}`);
}

function saveLeaderboardStore(state: LeaderboardStoreState): void {
  if (!state.boards.some(board => board.id === state.activeId)) throw new Error("所选榜单已删除，请重新选择。");
  for (const board of state.boards) {
    readDataset(JSON.stringify(board.dataset));
  }
  const raw = JSON.stringify(state);
  if (state.activeId !== cachedState?.activeId) window.sessionStorage.setItem(TAB_BOARD_KEY, state.activeId);
  window.localStorage.setItem(LEADERBOARD_STORAGE_KEY, raw);
  cachedRaw = raw;
  cachedState = state;
  listeners.forEach((listener) => listener());
}

export function updateLeaderboardStore(
  example: RankingDataset,
  updater: (previous: LeaderboardStoreState) => LeaderboardStoreState,
): Promise<LeaderboardStoreState> {
  if (!navigator.locks) return Promise.reject(new Error("浏览器未提供榜单写入锁。请通过 localhost 或 HTTPS 打开工作台。"));
  return navigator.locks.request(LEADERBOARD_STORAGE_KEY, () => {
    const current = loadLeaderboardStore(example, "");
    assertLeaderboardWritable(current);
    const next = updater(current);
    if (next !== current) saveLeaderboardStore(next);
    return next;
  });
}
