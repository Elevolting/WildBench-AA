import { useEffect, useRef, useState } from "react";
import type { CalibrationSnapshot } from "../../../../shared/charts/calibration-snapshot";
import { readCalibrationMatrixWorkDocument } from "../../../../shared/matrix-calibration-work";
import type { Item } from "../../../../shared/work-items";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { joinedHeaders } from "../../work-session-headers";
import { verifyExportHead } from "../live-export-head";
import { WorkConflict } from "../work-client";
import { CalibrationSaveUnconfirmed, readStudioCalibrationItem, saveStudioCalibrationItem,
  verifyStudioCalibrationSave } from "./studio-calibration-work";
import { applyCalibrationPanelEdits, CalibrationPanelInputError, calibrationResult,
  type CalibrationPanelEdit, type CalibrationPanelEdits } from "./studio-calibration-panel-model";

type Session = { library: string; item: Item; snapshot: CalibrationSnapshot; history: CalibrationSnapshot[] };
type Attempt = { action: "save" | "undo"; base: Session; next: CalibrationSnapshot; operationId: string };
type Action = "save" | "undo" | "verify" | "export";
type ExportAction = (verified: Item, verify: () => Promise<void>) => Promise<void>;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export function useCalibrationPanelSession(library: string, id: string) {
  const [session, setSession] = useState<Session | null>(null);
  const [edits, setEdits] = useState<CalibrationPanelEdits>(new Map());
  const [pending, setPending] = useState<Attempt | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState("");
  const [badInput, setBadInput] = useState<CalibrationPanelInputError | null>(null);
  const [report, setReport] = useState("");
  const [reload, setReload] = useState(0);
  const lease = useRef<symbol | null>(null), operation = useRef<symbol | null>(null);
  const currentWork = useRef<Session | null>(null);
  const currentEdits = useRef<CalibrationPanelEdits>(new Map());
  const pendingAttempt = useRef<Attempt | null>(null);
  useUnsavedWarning(edits.size > 0 || !!pending || busy === "save" || busy === "undo");

  useEffect(() => {
    const key = Symbol();
    lease.current = key;
    const allowed = () => lease.current === key && joinedHeaders()["X-WildBench-Library"] === library;
    void (async () => {
      try {
        const item = await readStudioCalibrationItem(library, id, allowed);
        await verifyExportHead({ library, kind: "matrix", id, version: item.version });
        if (!allowed()) return;
        const opened = { library, item, snapshot: readCalibrationMatrixWorkDocument(item.body.document), history: [] };
        currentWork.current = opened;
        setSession(opened);
      } catch (problem) {
        if (lease.current === key) setError(message(problem));
      }
    })();
    return () => {
      if (lease.current === key) {
        lease.current = null;
        operation.current = null;
        currentWork.current = null;
      }
    };
  }, [library, id, reload]);

  function clearFeedback() { setError(""); setBadInput(null); setReport(""); }
  function dropInputs() {
    currentEdits.current = new Map();
    setEdits(currentEdits.current);
    setBadInput(null);
  }
  function retain(attempt: Attempt | null) { pendingAttempt.current = attempt; setPending(attempt); }

  function revise(rowId: string, change: CalibrationPanelEdit) {
    if (operation.current || pendingAttempt.current) return;
    const row = currentWork.current?.snapshot.observations.find(row => row.rowId === rowId);
    if (!row) return;
    const joined = { ...currentEdits.current.get(rowId), ...change };
    if (joined.confidence === String(row.current.confidence)) delete joined.confidence;
    if (joined.result === calibrationResult(row.current.correct)) delete joined.result;
    const next = new Map(currentEdits.current);
    if (joined.confidence === undefined && joined.result === undefined) next.delete(rowId);
    else next.set(rowId, joined);
    currentEdits.current = next;
    setEdits(next);
    clearFeedback();
  }

  function cancel() {
    if (operation.current || pendingAttempt.current) return;
    dropInputs();
    clearFeedback();
    setReport("已取消未保存修改，没有写入。");
  }

  function refresh() {
    if (operation.current || (currentEdits.current.size && !pendingAttempt.current)) return;
    if (pendingAttempt.current) {
      if (!window.confirm("本次保存可能已经发生。放弃此页待确认输入，只重新读回实际版本吗？")) return;
      retain(null);
      dropInputs();
    }
    currentWork.current = null;
    setSession(null);
    clearFeedback();
    setReload(value => value + 1);
  }

  async function run(action: Action, exporter?: ExportAction) {
    const base = currentWork.current, key = lease.current, prior = pendingAttempt.current;
    if (!base || !key || operation.current || base.library !== library || base.item.id !== id ||
        joinedHeaders()["X-WildBench-Library"] !== library ||
        (action === "verify" ? prior?.base !== base : prior !== null) ||
        ((action === "undo" || action === "export") && currentEdits.current.size) ||
        (action === "save" && !currentEdits.current.size) || (action === "undo" && !base.history.length)) return;
    const allowed = () => lease.current === key && joinedHeaders()["X-WildBench-Library"] === library;
    const same = () => allowed() && currentWork.current === base;
    const job = Symbol();
    operation.current = job;
    setBusy(action);
    clearFeedback();
    let attempt: Attempt | null = null;
    try {
      if (action === "export") {
        if (!exporter) throw new Error("缺少导出方式。");
        const verify = async () => {
          if (!same()) throw new WorkConflict("校准预览已切换，请重新核对。");
          const item = await readStudioCalibrationItem(library, id, same);
          if (item.version !== base.item.version || item.body.document !== base.item.body.document) {
            throw new WorkConflict("校准副本的已保存版本已变化，请重新读回后再导出。");
          }
          await verifyExportHead({ library, kind: "matrix", id, version: base.item.version });
          if (!same()) throw new WorkConflict("校准预览已切换，请重新核对。");
        };
        await exporter(base.item, verify);
        if (same()) setReport("已导出经过版本核对的内容。");
        return;
      }
      attempt = action === "verify" ? prior! : { action, base, operationId: "calibration-" + action + "-" + crypto.randomUUID(),
        next: action === "save" ? applyCalibrationPanelEdits(base.snapshot, currentEdits.current) : base.history.at(-1)! };
      const save = action === "verify" ? verifyStudioCalibrationSave : saveStudioCalibrationItem;
      const item = await save(library, base.item, attempt.next, attempt.operationId, same);
      if (!same()) return;
      const changed = item.version > base.item.version;
      const history = attempt.action === "undo" ? base.history.slice(0, -1) : changed ? [...base.history, base.snapshot] : base.history;
      const accepted = { library, item, snapshot: readCalibrationMatrixWorkDocument(item.body.document), history };
      currentWork.current = accepted;
      setSession(accepted);
      retain(null);
      dropInputs();
      setReport(attempt.action === "undo" ? "已撤销上一笔保存 · v" + item.version :
        changed ? "已保存当前观测 · v" + item.version : "当前值相同，没有生成新版本。");
    } catch (problem) {
      if (allowed()) {
        if (attempt && problem instanceof CalibrationSaveUnconfirmed) retain(attempt);
        if (problem instanceof CalibrationPanelInputError) setBadInput(problem);
        setError(message(problem));
      }
    } finally {
      if (operation.current === job) {
        operation.current = null;
        if (allowed()) setBusy(null);
      }
    }
  }

  return {
    displayed: session?.library === library && session.item.id === id ? session : null,
    edits, pending, busy, error, badInput, report, revise, cancel, refresh, run,
    working: () => operation.current !== null,
    hasChanges: () => currentEdits.current.size > 0 || pendingAttempt.current !== null || operation.current !== null,
  };
}
