import { validId } from "../../../shared/work-library";

export type TimelineStudioLink = { kind: "none" } | { kind: "invalid" } | { kind: "timeline"; id: string };

/** A private timeline is never an ordinary Matrix startup. Even a malformed
 * protected link must fail closed without falling back to its open value. */
export function readTimelineStudioLink(params: Pick<URLSearchParams, "getAll">): TimelineStudioLink {
  const modes = params.getAll("protected");
  if (!modes.includes("timeline")) return { kind: "none" };
  const ids = params.getAll("open");
  if (modes.length !== 1 || ids.length !== 1 || !validId(ids[0])) return { kind: "invalid" };
  return { kind: "timeline", id: ids[0] };
}

const protectedModes=["timeline","linked","calibration","paired","quarter","raw-metric","benchmark-editions","personality"] as const;
type ProtectedMode=typeof protectedModes[number];
export type ProtectedStudioLink={kind:"none"}|{kind:"invalid"}|{kind:ProtectedMode;id:string};
export function readProtectedStudioLink(params:Pick<URLSearchParams,"getAll">):ProtectedStudioLink{
 const modes=params.getAll("protected"),ids=params.getAll("open");
 if(!modes.length)return {kind:"none"};
 const kind=protectedModes.find(mode=>mode===modes[0]);
 return modes.length===1&&ids.length===1&&kind&&validId(ids[0])?{kind,id:ids[0]}:{kind:"invalid"};
}
export function ordinaryStudioRequested(url: URL): string | null {
  return url.pathname.replace(/\/$/, "") === "/builder/studio" &&
    readProtectedStudioLink(url.searchParams).kind === "none" ? url.searchParams.get("open") : null;
}
