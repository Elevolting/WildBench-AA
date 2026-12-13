import type { RankingPair } from "../../../shared/ranking-presentation";

export type { RankingPair } from "../../../shared/ranking-presentation";
export type ComparisonSide = "left" | "right";

function snapshotPrefixes(query: URLSearchParams) {
  const prefixes = new Set<string>();
  query.forEach((_, name) => {
    const match = /^(snapshot-.*)-(left|right)$/.exec(name);
    if (match) prefixes.add(match[1]);
  });
  return prefixes;
}

function isSnapshot(prefix: string, query: URLSearchParams) {
  return query.has("snapshot") && prefix === `snapshot-${query.get("snapshot")}`;
}

export function readRankingPair(keys: readonly string[], prefix: string, query: URLSearchParams) {
  if (isSnapshot(prefix, query)) {
    // A recipient may change only the snapshot parameter. Never combine two
    // sources or treat an invalid selection as permission to show the top two.
    const prefixes = snapshotPrefixes(query);
    const current = prefixes.has(prefix);
    if (prefixes.size) {
      const source = current ? prefix : [...prefixes][0];
      const side = (name: ComparisonSide) => {
        const values = query.getAll(`${source}-${name}`);
        return values.length === 1 && values[0].startsWith("model:") ? values[0] : "";
      };
      const conflict = (!current && prefixes.size > 1) || query.getAll("snapshot").length !== 1;
      return resolveRankingPair(keys, {
        left: conflict ? "" : side("left"), right: conflict ? "" : side("right"),
      }, true);
    }
  }
  const left = query.get(`${prefix}-left`) ?? "";
  const right = query.get(`${prefix}-right`) ?? "";
  return resolveRankingPair(keys, { left, right });
}

/** Remove stale snapshot picks on every explicit selection, swap or clear. */
export function rankingPairQuery(prefix: string, query: URLSearchParams, pair: RankingPair) {
  const changes: Record<string, string> = {};
  if (isSnapshot(prefix, query)) {
    changes.snapshot = query.get("snapshot")!;
    for (const source of snapshotPrefixes(query)) {
      changes[`${source}-left`] = "";
      changes[`${source}-right`] = "";
    }
  }
  changes[`${prefix}-left`] = pair.left;
  changes[`${prefix}-right`] = pair.right;
  return changes;
}

export function resolveRankingPair(keys: readonly string[], selection: RankingPair, explicitlyRequested = false) {
  const { left } = selection;
  const right = selection.right === left ? "" : selection.right;
  const hasPicks = explicitlyRequested || Boolean(left || right);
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
