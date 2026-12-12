import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { catalogDisplayName, catalogPublisherLabel, hasRankingModel } from "./catalog-display-name";
import type { ModelPreset } from "./model-preset-entries";
import styles from "./model-library.module.css";

const prefix = "studio-model-library-detail";

interface TargetBoard {
  id: string;
  title: string;
  metric: string;
}

async function loadRankingActions() {
  const [store, storage, example] = await Promise.all([
    import("./leaderboard-store"), import("./leaderboard-storage"), import("./example.json"),
  ]);
  return { ...store, ...storage, example: example.default };
}

export function ModelLibraryRankingAdd({ model }: { model: ModelPreset }) {
  const [target, setTarget] = useState<TargetBoard | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      await action();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function prepare() {
    return run(async () => {
      const { example, loadLeaderboardStore } = await loadRankingActions();
      const state = loadLeaderboardStore(example, "");
      if (state.readError) throw new Error(state.readError);
      if (state.recovery) throw new Error(`榜单需要先恢复。请打开工作台处理恢复提示。${state.recovery.reason}`);
      const board = state.boards.find(({ id }) => id === state.activeId);
      if (!board) throw new Error("没有可用的当前单榜。请在工作台选定一个榜单。");
      setTarget({ id: board.id, title: board.dataset.title, metric: board.dataset.metric });
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("score");
    if (!target || !(input instanceof HTMLInputElement) || !input.checkValidity() || !Number.isFinite(input.valueAsNumber)) return;
    const score = input.valueAsNumber;
    return run(async () => {
      const { example, updateLeaderboardStore, updateBoardDataset } = await loadRankingActions();
      await updateLeaderboardStore(example, state => {
        const current = state.boards.find(board => board.id === target.id);
        if (!current || state.activeId !== target.id || current.dataset.metric !== target.metric || current.dataset.title !== target.title) {
          throw new Error("当前单榜或评分指标已变化。请重新读取目标榜单，再确认提交。");
        }
        const name = catalogDisplayName(model);
        const provider = catalogPublisherLabel(model);
        if (hasRankingModel(current.dataset.models, { name, provider })) {
          throw new Error(`「${name}」已在当前单榜。请在工作台修改已有分数。`);
        }
        const models = [...current.dataset.models, { name, provider, score, cost: null, publicApi: null, featured: true }];
        return updateBoardDataset(state, current.id, { ...current.dataset, models }, new Date().toISOString());
      });
      setSaved(true);
    });
  }

  if (saved && target) return <div className={styles.notice} role="status" id={`${prefix}-added`}>
    已加入「{target.title}」。 <Link href="/builder/studio" id={`${prefix}-open-board`} className={styles.sourceLink}>打开单榜工作台</Link>
  </div>;

  return <div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {target ? <form onSubmit={submit} id={`${prefix}-add-form`} className={styles.customForm} aria-busy={pending}>
      <p>目标榜单「{target.title}」</p>
      <label htmlFor={`${prefix}-score`}>分数 · {target.metric}</label>
      <input id={`${prefix}-score`} name="score" type="number" step="any" min={-1e9} max={1e9} required autoFocus disabled={pending} />
      <div className={styles.controls}>
        <button type="button" id={`${prefix}-cancel-add`} className={styles.customToggle} disabled={pending}
          onClick={() => { setTarget(null); setError(""); }}>取消</button>
        <button type="button" id={`${prefix}-reload-board`} className={styles.customToggle} disabled={pending} onClick={prepare}>重新读取目标榜单</button>
        <button type="submit" id={`${prefix}-submit-add`} className={styles.customToggle} disabled={pending}>确认加入</button>
      </div>
    </form> : <div className={styles.controls}>
      <button type="button" id={`${prefix}-start-add`} className={styles.customToggle} disabled={pending} onClick={prepare}>
        <Plus size={15} aria-hidden="true" /> 加入当前单榜
      </button>
    </div>}
  </div>;
}
