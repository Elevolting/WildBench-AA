import { useEffect, useRef, useState } from "react";
import type { Item } from "../../../../shared/work-items";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { pinWorkDestination } from "../../work-session-headers";
import { verifyExportHead } from "../../live-export-head";
import { WorkConflict } from "../work-conflict";
import { observationPageSize } from "./observation-page";
import type { Observation, observationWork } from "./observation-work";

type FieldError = TypeError & { rowId: string };
type Action = "save" | "undo" | "verify" | "export";
type ExportAction = (verified: Item, verify: () => Promise<void>) => Promise<void>;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const visitChanged = "原工作库连接已变化，请回到原库重新读回后核对。";

export interface ObservationEditor<S extends Observation, E extends object, I extends FieldError> {
  work: ReturnType<typeof observationWork<S>>;
  InputError: new (...args: never[]) => I;
  prune: (snapshot: S, rowId: string, edit: E) => E | undefined;
  apply: (snapshot: S, edits: ReadonlyMap<string, E>) => S;
}

export function useObservationPanel<S extends Observation, E extends object, I extends FieldError>(
  library: string, id: string, editor: ObservationEditor<S, E, I>,
) {
  type Session = { library: string; item: Item; snapshot: S; history: S[] };
  type Attempt = { action: "save" | "undo"; base: Session; next: S; operationId: string };
  const { work } = editor;
  const [session, setSession] = useState<Session | null>(null);
  const [edits, setEdits] = useState<ReadonlyMap<string, E>>(new Map());
  const [pending, setPending] = useState<Attempt | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [badInput, setBadInput] = useState<I | null>(null);
  const [report, setReport] = useState("");
  const [reload, setReload] = useState(0);
  const lease = useRef<(() => boolean) | null>(null), operation = useRef<symbol | null>(null);
  const currentWork = useRef<Session | null>(null);
  const currentEdits = useRef<ReadonlyMap<string, E>>(new Map());
  const pendingAttempt = useRef<Attempt | null>(null);
  useUnsavedWarning(edits.size > 0 || !!pending || busy === "save" || busy === "undo");

  useEffect(() => {
    const key = pinWorkDestination(library);
    lease.current = key;
    const allowed = () => lease.current === key && key();
    void (async () => {
      try {
        const item = await work.read(library, id, allowed);
        await verifyExportHead({ library, kind: "matrix", id, version: item.version });
        if (!allowed()) throw new WorkConflict(visitChanged);
        const opened = { library, item, snapshot: work.parse(item.body.document), history: [] };
        currentWork.current = opened;
        setSession(opened);
      } catch (problem) {
        if (lease.current === key) setError(key() ? message(problem) : visitChanged);
      }
    })();
    return () => {
      if (lease.current === key) {
        lease.current = null;
        operation.current = null;
        currentWork.current = null;
      }
    };
  }, [library, id, reload, work]);

  function clearFeedback() { setError(""); setBadInput(null); setReport(""); }
  function dropInputs() {
    currentEdits.current = new Map();
    setEdits(currentEdits.current);
    setBadInput(null);
  }
  function retain(attempt: Attempt | null) { pendingAttempt.current = attempt; setPending(attempt); }

  function revise(rowId: string, change: E) {
    if (!session || session !== currentWork.current || operation.current || pendingAttempt.current) return;
    const draft = editor.prune(session.snapshot, rowId, { ...currentEdits.current.get(rowId), ...change });
    const next = new Map(currentEdits.current);
    if (!draft) return;
    if (Object.keys(draft).length) next.set(rowId, draft);
    else next.delete(rowId);
    currentEdits.current = next;
    setEdits(next);
    clearFeedback();
  }

  function cancel() {
    if (session !== currentWork.current || operation.current || pendingAttempt.current) return;
    dropInputs();
    clearFeedback();
    setReport("已取消未保存修改，没有写入。");
  }

  function refresh() {
    if (session !== currentWork.current || operation.current || (currentEdits.current.size && !pendingAttempt.current)) return;
    if (pendingAttempt.current) {
      if (!window.confirm("本次保存可能已经发生。放弃此页待确认输入，只重新读回实际版本吗？")) return;
      retain(null);
      dropInputs();
    }
    currentWork.current = null;
    setSession(null);
    clearFeedback();
    setPage(0);
    setReload(value => value + 1);
  }

  async function run(...[action, exporter]: [Exclude<Action, "export">] | ["export", ExportAction]) {
    const base = currentWork.current, key = lease.current, prior = pendingAttempt.current;
    if (!base || base !== session || !key || operation.current || base.library !== library || base.item.id !== id ||
        (action === "verify" ? prior?.base !== base : prior !== null) ||
        ((action === "undo" || action === "export") && currentEdits.current.size) ||
        (action === "save" && !currentEdits.current.size) || (action === "undo" && !base.history.length)) return;
    if (!key()) { setError(visitChanged); return; }
    const allowed = () => lease.current === key && key();
    const same = () => allowed() && currentWork.current === base;
    const job = Symbol();
    operation.current = job;
    setBusy(action);
    clearFeedback();
    let attempt: Attempt | null = null;
    try {
      if (action === "export") {
        const verify = async () => {
          if (!same()) throw new WorkConflict(work.label + "预览已切换，请重新核对。");
          const item = await work.read(library, id, same);
          if (item.version !== base.item.version || item.body.document !== base.item.body.document) {
            throw new WorkConflict(work.label + "副本的已保存版本已变化，请重新读回后再导出。");
          }
          await verifyExportHead({ library, kind: "matrix", id, version: base.item.version });
          if (!same()) throw new WorkConflict(work.label + "预览已切换，请重新核对。");
        };
        await exporter(base.item, verify);
        if (same()) setReport("已导出经过版本核对的内容。");
        return;
      }
      attempt = action === "verify" ? prior! : { action, base, operationId: work.name + "-" + action + "-" + crypto.randomUUID(),
        next: action === "save" ? editor.apply(base.snapshot, currentEdits.current) : base.history.at(-1)! };
      const save = action === "verify" ? work.verify : work.save;
      const item = await save(library, base.item, attempt.next, attempt.operationId, same);
      if (!same()) throw new WorkConflict(visitChanged);
      const changed = item.version > base.item.version;
      const history = attempt.action === "undo" ? base.history.slice(0, -1) : changed ? [...base.history, base.snapshot] : base.history;
      const accepted = { library, item, snapshot: work.parse(item.body.document), history };
      currentWork.current = accepted;
      setSession(accepted);
      retain(null);
      dropInputs();
      setReport(attempt.action === "undo" ? "已撤销上一笔保存 · v" + item.version :
        changed ? "已保存当前观测 · v" + item.version : "当前值相同，没有生成新版本。");
    } catch (problem) {
      if (lease.current === key) {
        if (attempt && problem instanceof work.Unconfirmed) retain(attempt);
        if (problem instanceof editor.InputError) {
          // Commit the offending page so clearing the error on the first keystroke cannot unmount the field.
          const index = base.snapshot.observations.findIndex(row => row.rowId === problem.rowId);
          if (index >= 0) setPage(Math.floor(index / observationPageSize));
          setBadInput(problem);
        }
        setError(key() ? message(problem) : visitChanged);
      }
    } finally {
      if (operation.current === job) {
        operation.current = null;
        if (lease.current === key) setBusy(null);
      }
    }
  }

  return {
    displayed: session?.library === library && session.item.id === id ? session : null,
    prefix: "studio-" + work.name, label: work.label, page, setPage,
    edits, pending, busy, error, badInput, report, revise, cancel, refresh, run,
    working: () => operation.current !== null,
    hasChanges: () => currentEdits.current.size > 0 || pendingAttempt.current !== null || operation.current !== null,
  };
}
