import {isCenterPrivateMatrixText} from "./center-private-matrix-policy";
import type { Item } from "../../../shared/work-items";
import { validId, type WorkSummary } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import { workClient, WorkConflict } from "./work-client";

export const centerIntervalNotice = "私有区间矩阵请在同一工作库使用「在 Studio 打开原值表」。普通打开、便携 JSON 和历史恢复不支持其原名次资料。";

export function isCenterIntervalDenied(issue: unknown): boolean {
  return issue instanceof Error && issue.message === "请求未完成：PRIVATE_INTERVAL_WORK_REQUIRED";
}

/** Never give a dedicated private matrix wrapper to the ordinary WorkCenter editor. */
export function ordinaryCenterItem(item: Item | null): Item | null {
  return item?.body.kind === "matrix" && isCenterPrivateMatrixText(item.body.document) ? null : item;
}

const transport = {
  library: () => joinedHeaders()["X-WildBench-Library"],
  exact: (id: string) => workClient.directory(id, "studio-exact"),
};

type StudioSelection = Pick<WorkSummary, "id" | "kind" | "version" | "trashed">;

/** The caller only receives an identity, never the private document. */
export async function verifyCenterStudioMatrix(library: string, target: StudioSelection, stillSelected: () => boolean,
  api = transport): Promise<{ id: string; library: string; version: number }> {
  const { id, version } = target;
  const changed = "工作库或当前选择已变化，请刷新后重新选择要在 Studio 打开的矩阵。";
  const check = () => {
    if (!validId(library) || api.library() !== library || !stillSelected()) throw new WorkConflict(changed);
  };
  check();
  if (!validId(id) || target.kind !== "matrix" || target.trashed !== false ||
      !Number.isSafeInteger(version) || version < 1) throw new WorkConflict(changed);
  const { current, items } = await api.exact(id);
  check();
  const matches = items.filter(row => row.id === id);
  if (matches.length !== 1 || matches[0].version !== version || matches[0].kind !== "matrix" ||
      matches[0].trashed !== false || !current || current.id !== id || current.body.id !== id ||
      current.body.kind !== "matrix" || current.version !== version) throw new WorkConflict(changed);
  return { id, library, version };
}
