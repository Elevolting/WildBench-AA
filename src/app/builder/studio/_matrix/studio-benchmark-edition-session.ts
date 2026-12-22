import { useEffect, useRef, useState } from "react";
import { assertBenchmarkEditionMatrixUpdate, readBenchmarkEditionMatrixWork, type BenchmarkEditionMatrixWork }
  from "../../../../shared/charts/benchmark-edition-matrix-work";
import type { Item } from "../../../../shared/work-items";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { joinedHeaders } from "../../work-session-headers";
import { benchmarkEditionEditOperation, prepareStudioBenchmarkEditionSave, readStudioBenchmarkEditionItem }
  from "./studio-benchmark-edition-work";
import { ProtectedMatrixSaveUnconfirmed } from "./studio-protected-matrix-transport";
import type { LinkedAttempt } from "./studio-linked-work";

type Saved = { item: Item; work: BenchmarkEditionMatrixWork; undo: string[]; sequence: number };
type Pending = { base: Saved; next: string; attempt: LinkedAttempt<Item>; undo: boolean };
type Export = (saved: Saved, check: () => Promise<void>) => Promise<void>;
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

export function useBenchmarkEditionSession(library: string, id: string) {
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState<Saved>(), live = useRef<Saved | undefined>(undefined);
  const [pending, setPending] = useState<Pending>(), held = useRef<Pending | undefined>(undefined);
  const [busy, setBusy] = useState(false), inFlight = useRef(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const lease = useRef<symbol | undefined>(undefined);
  useUnsavedWarning(dirty || busy || !!pending);

  function allowed(key: symbol | undefined) {
    return !!key && key === lease.current && joinedHeaders()["X-WildBench-Library"] === library;
  }

  useEffect(() => {
    const key = Symbol();
    lease.current = key;
    const active = () => lease.current === key && joinedHeaders()["X-WildBench-Library"] === library;
    void readStudioBenchmarkEditionItem(library, id, active).then(item => {
      if (!active()) return;
      const data = { item, work: readBenchmarkEditionMatrixWork(item.body.document), undo: [], sequence: 0 };
      live.current = data; setSaved(data);
    }).catch(problem => { if (lease.current === key) setError(errorText(problem)); });
    return () => {
      if (lease.current === key) { lease.current = undefined; live.current = undefined; }
    };
  }, [library, id, reload]);

  function lockPending(value?: Pending) { held.current = value; setPending(value); }

  async function run(job: (base: Saved, current: () => boolean) => Promise<void>, allowPending = false) {
    const base = live.current, key = lease.current;
    if (!base || !allowed(key) || inFlight.current || (held.current && !allowPending)) return;
    const current = () => allowed(key) && live.current === base;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try { await job(base, current); }
    catch (problem) { if (allowed(key)) setError(errorText(problem)); }
    finally { inFlight.current = false; if (allowed(key)) setBusy(false); }
  }

  function accept(entry: Pending, item: Item) {
    const { base, next, undo } = entry;
    const changed = next !== base.item.body.document;
    if (item.id !== base.item.id || item.version !== base.item.version + (changed ? 1 : 0) || item.body.document !== next) {
      throw new Error("核实的正文或版本不等于本次保存，请保留输入。");
    }
    const work = readBenchmarkEditionMatrixWork(next);
    assertBenchmarkEditionMatrixUpdate(base.work, work);
    const opened = { item, work, sequence: base.sequence + 1, undo: undo ? base.undo.slice(0, -1) :
      changed ? [...base.undo, base.item.body.document] : base.undo };
    live.current = opened; setSaved(opened); lockPending(); setDirty(false);
    setNotice(undo ? "已撤销上次保存 · v" + item.version : changed ? "已保存所改原数 · v" + item.version : "原数相同，没有新增版本。");
  }

  function save(next: string, undo = false) {
    return run(async (base, current) => {
      const operation = await benchmarkEditionEditOperation(library, base.item, next, current);
      if (!current()) return;
      const entry: Pending = { base, next, undo, attempt: prepareStudioBenchmarkEditionSave(library, base.item, next, operation, current) };
      try {
        const result = await entry.attempt.commit();
        if (current()) accept(entry, result);
      } catch (problem) {
        if (current() && problem instanceof ProtectedMatrixSaveUnconfirmed) lockPending(entry);
        throw problem;
      }
    });
  }

  function verifyPending() {
    return run(async (base, current) => {
      const entry = held.current;
      if (!entry || entry.base !== base) return;
      const result = await entry.attempt.verify();
      if (current()) accept(entry, result);
    }, true);
  }

  function refreshing() {
    if (inFlight.current || !allowed(lease.current) || (dirty && !held.current)) return false;
    if (held.current && !window.confirm("原保存可能已完成。放弃此页输入，只重新读回活动版本吗？")) return false;
    live.current = undefined; setSaved(undefined); lockPending(); setDirty(false); setError(""); setNotice(""); setReload(value => value + 1);
    return true;
  }

  function exporting(deliver: Export) {
    if (dirty) return;
    return run(async (base, current) => {
      const verify = async () => {
        if (!current()) throw new Error("预览已切换，请重新核对。");
        const item = await readStudioBenchmarkEditionItem(library, id, current);
        if (item.version !== base.item.version || item.body.document !== base.item.body.document) {
          throw new Error("活动版本与预览不同，请重新读回再导出。");
        }
      };
      await verify();
      await deliver(base, verify);
      if (current()) setNotice("已导出核对过的 v" + base.item.version);
    });
  }

  return { saved, busy, pending, error, notice, dirty, setDirty, save, verifyPending, refreshing, exporting,
    working: () => inFlight.current, unsaved: () => dirty || !!held.current || inFlight.current };
}
