import type { BenchmarkMember, BenchmarkParticipant } from "./benchmark-participant";
import { projectPublicComposition, type PublicComposition } from "./public-participant";

/** This is a display projection, not a score binding or a transferable recipe. In
 * particular, locally valid but unsafe labels must not prevent recovery of that version. */
export type RevisionComposition = PublicComposition | "withheld";
export function revisionComposition(participant: BenchmarkParticipant): RevisionComposition {
  try { return projectPublicComposition(participant); }
  catch (error) { if (error instanceof TypeError) return "withheld"; throw error; }
}

const sameMember = (a: BenchmarkMember, b: BenchmarkMember) => a.kind === b.kind && a.catalogId === b.catalogId;

/** Compare the original definitions on the server. Only categorical changes leave it. */
export function revisionParticipantChanges(before?: BenchmarkParticipant, after?: BenchmarkParticipant): string[] {
  if (!before || !after) return before ? ["解除参评绑定"] : after ? ["登记参评绑定"] : [];
  const changes: string[] = [];
  if (before.id !== after.id) changes.push("更换参评对象");
  if (before.displayName !== after.displayName) changes.push("参评别名");
  if (before.mode !== after.mode) changes.push("协作模式");
  const left = before.members, right = after.members;
  const ordered = left.length === right.length && left.every((member, i) => sameMember(member, right[i]));
  const swapped = !ordered && left.length === 2 && right.length === 2 &&
    sameMember(left[0], right[1]) && sameMember(left[1], right[0]);
  if (!ordered) changes.push(swapped ? "成员顺序" : "成员构成");
  // Keep roles with their members on a swap. If a member was replaced, compare
  // settings only for unambiguously retained members; never infer its replacement's history.
  const pairs: [BenchmarkMember, BenchmarkMember][] = [];
  left.forEach((member, i) => {
    if (ordered || swapped) pairs.push([member, right[swapped ? 1 - i : i]]);
    else {
      const matches = right.filter(other => sameMember(member, other));
      if (matches.length === 1 && left.filter(other => sameMember(member, other)).length === 1) pairs.push([member, matches[0]]);
    }
  });
  if (pairs.some(([a,b]) => a.name !== b.name || a.provider !== b.provider)) changes.push("成员显示资料");
  if (pairs.some(([a,b]) => a.role !== b.role)) changes.push("成员角色");
  if (pairs.some(([a,b]) => a.version !== b.version)) changes.push("成员版本");
  if (pairs.some(([a,b]) => a.effort !== b.effort || a.serviceTier !== b.serviceTier)) changes.push("成员档位");
  if (pairs.some(([a,b]) => a.endpoint !== b.endpoint || a.configuration !== b.configuration)) changes.push("私有运行设置有变化");
  return changes;
}
