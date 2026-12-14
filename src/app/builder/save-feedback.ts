// Present only the signals supplied by the current editor. In particular a
// delayed receipt cannot tell us whether or not a write reached the library.
type SaveState = "idle" | "readonly" | "loading" | "busy" | "saving" | "saved" | "failed" | "conflict";
type SavePhase = SaveState | "unsaved" | "verification";

const captions: Record<SavePhase, string> = {
  idle: "", readonly: "只读", loading: "读取中", busy: "处理中",
  saving: "保存中", saved: "已保存", failed: "未确认", conflict: "冲突",
  unsaved: "待提交", verification: "待核对",
};

export function saveFeedback(state: SaveState, { draft = false, review = false }: {
  draft?: boolean;
  review?: boolean;
} = {}) {
  // A second edit can coexist with a pending check. Preserve both signals,
  // while an active operation or a confirmed conflict keeps its own label.
  let phase: SavePhase = state;
  if (state === "idle" || state === "saved" || state === "failed") {
    if (review) phase = "verification";
    else if (draft && state !== "failed") phase = "unsaved";
  }
  return {
    phase, caption: captions[phase],
    attributes: {
      "data-save-phase": phase,
      "data-save-draft": draft || undefined,
      "data-save-review": review || undefined,
    },
  };
}
