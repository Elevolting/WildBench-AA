import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { onBoardAction, preventRepeatedBoardAction } from "../board-action";
import { apiPrefix } from "../../../shared/import-api";
import { itemsRoute } from "../../../shared/work-items";
import { workRoute, type WorkSummary } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import styles from "../builder.module.css";
import { dropPartial, preparePartial, startPartialOwner, readPartials, verifyPartial, type NumberPartial, type PartialCellRef, type PartialScope } from "./partial-number";

const refresh = "wildbench:number-partials";
export function refreshPartials() {
  window.dispatchEvent(new Event(refresh));
}

type Target = { cell: PartialCellRef; fill: () => void };

// The shelf never commits. Even a valid recovered string stays inert on blur
// until the user edits it. An old version is for manual comparison only.
export function PartialNumberShelf({ scope, active, target, warning, currentScope, matchesHead }: {
  scope: PartialScope;
  currentScope: () => PartialScope | undefined;
  matchesHead: (item: NumberPartial) => boolean;
  active: Set<string>;
  target: (item: NumberPartial) => Target | undefined;
  warning?: string;
}) {
  const { library, kind, id, version } = scope;
  const [stored, setStored] = useState<ReturnType<typeof readPartials>>();
  const [error, setError] = useState("");
  useEffect(() => {
    void startPartialOwner();
    const load = () => setStored(readPartials({ library, kind, id, version }));
    function changed(event: StorageEvent) {
      if (!event.key || event.key.startsWith("wildbench.partial-number.v1.")) load();
    }
    load();
    window.addEventListener("storage", changed);
    window.addEventListener(refresh, load);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener(refresh, load);
    };
  }, [library, kind, id, version]);

  function match(item: NumberPartial) {
    if (item.expired || item.version !== version) return;
    const slot = target(item);
    return slot && slot.cell.initial === item.initial ? slot : undefined;
  }
  const latest = useRef<{ match: typeof match; currentScope: typeof currentScope; active: Set<string> } | null>(null);
  const checking = useRef(false);
  useLayoutEffect(() => {
    latest.current = { match, currentScope, active };
    return () => { latest.current = null; };
  });

  function sameScope(live?: PartialScope) {
    return live?.library === library && live.kind === kind && live.id === id && live.version === version &&
      joinedHeaders()["X-WildBench-Library"] === library;
  }

  // A → B → A must not revive a request started before the switch.
  const generation = useRef(0);
  useLayoutEffect(() => {
    generation.current++;
  }, [library, kind, id, version]);

  async function handle(item: NumberPartial, discard: boolean) {
    if (checking.current || !sameScope(currentScope())) return;
    if (discard && !window.confirm("仅放弃此条本地数字片段？不会修改工作库或删除保存回执。")) return;
    const started = generation.current;
    const { token } = item;
    let moved = false;
    const interrupt = () => { moved = true; };
    const current = () => {
      const live = latest.current;
      return !moved && generation.current === started && !!live && sameScope(live.currentScope()) &&
        !live.active.has(token) && (discard || !!live.match(item));
    };
    // The first response may already be stale when it arrives. Repeat under
    // the previous owner's lock before taking the fragment; never save here.
    async function check() {
      const response = await fetch(apiPrefix + (kind === "ranking" ? workRoute : itemsRoute), {
        headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) return "无法核对工作库，未恢复。请先复制片段再重试。";
      const { items }: { items: WorkSummary[] } = await response.json();
      const matches = items.filter(row => row.id === id);
      if (matches.length !== 1 || matches[0].trashed !== false || matches[0].kind !== kind ||
          matches[0].version !== version) {
        return "原作品已回收或版本已变化，未恢复。请先复制片段，刷新后再核对。";
      }
    }
    if (!current()) return;
    checking.current = true;
    window.addEventListener("input", interrupt, true);
    window.addEventListener("focusin", interrupt, true);
    try {
      if (!discard) {
        const issue = await check();
        if (!current()) return;
        if (issue) { setError(issue); return; }
      }
      const claim = await preparePartial(item, { current, check: discard ? undefined : check });
      const live = latest.current;
      if (!live || !current()) return;
      if (!claim.item || claim.item.token !== token) { setError(claim.issue ?? "本地片段已变更。"); return; }
      if (discard) { setError(dropPartial(scope, claim.item) ?? ""); return; }
      const slot = live.match(claim.item);
      const problem = slot ? verifyPartial(slot.cell, claim.item) : "单元格已变化或有待稿，请先核对。";
      setError(problem ?? "");
      if (!problem && slot) slot.fill();
    } catch {
      if (current()) setError("未能核对工作库或本地片段，未恢复或删除。请先复制原文。");
    } finally {
      window.removeEventListener("input", interrupt, true);
      window.removeEventListener("focusin", interrupt, true);
      checking.current = false;
      refreshPartials();
    }
  }

  const issue = [warning, error, stored?.issue].filter(Boolean).join(" ");
  // A crash can land after the write and before local cleanup. Matching the
  // new head is not proof of authorship: fold these records, never delete them.
  const pending: NumberPartial[] = [], matching: NumberPartial[] = [];
  for (const item of stored?.items ?? []) {
    if (active.has(item.token) || item.library !== library || item.id !== id || item.kind !== kind) continue;
    if (item.version < version && matchesHead(item)) matching.push(item);
    else pending.push(item);
  }
  return <>
    {issue && <div role="alert" data-testid="number-partial-warning" className={styles.error}>{issue}</div>}
    {matching.length > 0 && <details data-testid="number-partial-matching" onKeyDown={preventRepeatedBoardAction}>
      <summary>与当前值一致的旧片段（{matching.length}）</summary>
      {matching.map(item => <div key={item.token} style={{ overflowWrap: "anywhere" }}>
        {id} v{item.version} · 行 {item.row} / 列 {item.field}：<code>{JSON.stringify(item.text)}</code>
        <button type="button" className={styles.chipBtn}
          onClick={event => onBoardAction(() => void handle(item, true))(event)}>清除此条记录</button>
      </div>)}
    </details>}
    {pending.map(item =>
      <div key={item.token} role="status" data-testid="number-partial" data-work={id} data-kind={kind}
        data-version={item.version} data-row={item.row} data-field={item.field} className={styles.notice}
        style={{ overflowWrap: "anywhere" }} onKeyDown={preventRepeatedBoardAction}>
        <span>本地数字片段 · {id} v{item.version} · 行 {item.row} / 列 {item.field}：
          <code>{JSON.stringify(item.text)}</code>（原值 {item.initial ?? "缺测"}）。</span>
        {match(item) ? <button type="button" className={styles.chipBtn} data-testid="number-partial-recover"
          onClick={event => onBoardAction(() => void handle(item, false))(event)}>取回到输入框</button> :
          <span>{item.expired ? "已过期" : item.version !== version ? "版本已变化" : "当前格不可用或有待稿"}，仅供复制核对，不自动套用。</span>}
        <button type="button" className={styles.chipBtn} data-testid="number-partial-discard"
          onClick={event => onBoardAction(() => void handle(item, true))(event)}>放弃此片段</button>
      </div>)}
  </>;
}
