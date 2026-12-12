import type { RankingPair } from "../../../shared/ranking-presentation";

export type { RankingPair } from "../../../shared/ranking-presentation";
export type ComparisonSide = "left" | "right";

export function readRankingPair(keys: readonly string[], prefix: string, query: URLSearchParams) {
  const left = query.get(`${prefix}-left`) ?? "";
  const requestedRight = query.get(`${prefix}-right`) ?? "";
  return resolveRankingPair(keys, { left, right: requestedRight });
}

export function resolveRankingPair(keys: readonly string[], selection: RankingPair) {
  const { left } = selection;
  const right = selection.right === left ? "" : selection.right;
  const hasPicks = Boolean(left || right);
  const leftIndex = hasPicks ? (left ? keys.indexOf(left) : -1) : keys.length > 0 ? 0 : -1;
  const rightIndex = hasPicks ? (right ? keys.indexOf(right) : -1) : keys.length > 1 ? 1 : -1;
  return {
    left, right, hasPicks, leftIndex, rightIndex,
    canCompare: leftIndex >= 0 && rightIndex >= 0 && leftIndex !== rightIndex,
  };
}

export function chooseRankingSide({ left, right }: RankingPair, side: ComparisonSide, key: string): RankingPair {
  if ((side === "left" ? right : left) === key) return { left: right, right: left };
  return { left, right, [side]: (side === "left" ? left : right) === key ? "" : key };
}

/** When a filter hides a selected row, editing its partner must preserve the missing row's identity. */
export function changeRankingPair(
  keys: readonly string[], pair: ReturnType<typeof readRankingPair>, a: number, b: number,
): RankingPair {
  const left = keys[pair.leftIndex] ?? pair.left;
  const right = keys[pair.rightIndex] ?? pair.right;
  if (a === b) return { left: right, right: left };
  return { left: keys[a] ?? left, right: keys[b] ?? right };
}
