import { changeRankingQuery } from "../ranking-browser-state";
import { changeRankingPair, chooseRankingSide, readRankingPair, resolveRankingPair, type ComparisonSide, type RankingPair } from "./ranking-pair";

export type { ComparisonSide } from "./ranking-pair";

export function useRankingComparison(keys: readonly string[], prefix: string, query: URLSearchParams) {
  return comparisonActions(keys, readRankingPair(keys, prefix, query), ({ left, right }) =>
    changeRankingQuery({ [`${prefix}-left`]: left, [`${prefix}-right`]: right }));
}

export function studioComparison(
  keys: readonly string[], prefix: string, query: URLSearchParams,
  saved: RankingPair | undefined, onSave: (pair: RankingPair | undefined) => void,
) {
  const requested = readRankingPair(keys, prefix, query);
  const pair = requested.hasPicks || !saved ? requested : resolveRankingPair(keys, saved);
  return comparisonActions(keys, pair, next => {
    if (requested.hasPicks) changeRankingQuery({ [`${prefix}-left`]: "", [`${prefix}-right`]: "" });
    onSave(next.left || next.right ? next : undefined);
  });
}

function comparisonActions(keys: readonly string[], pair: ReturnType<typeof readRankingPair>, update: (next: RankingPair) => void) {
  return {
    ...pair,
    change: (a: number, b: number) => update(changeRankingPair(keys, pair, a, b)),
    choose: (side: ComparisonSide, key: string) => update(chooseRankingSide(pair, side, key)),
    clear: () => update({ left: "", right: "" }),
  };
}
