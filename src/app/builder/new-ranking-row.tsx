import { useState, type FormEvent } from "react";
import { MODEL_LABEL_MAX_LENGTH } from "../../shared/catalog/model-label";
import type { RankedModel } from "./model-ranking";
import { ProviderCapsuleField } from "./provider-capsule-picker";
import { parseRankingInput } from "./_leaderboards/ranking-input";
import { useUnsavedWarning } from "./use-unsaved-warning";
import styles from "./builder.module.css";
import fieldStyles from "./editor-fields.module.css";

interface RowDraft {
  name: string;
  provider: string;
  score: string;
  publicApi: boolean | null;
}

const empty: RowDraft = { name: "", provider: "", score: "", publicApi: null };

export function hasNewRowInput(row: RowDraft): boolean {
  return Boolean(row.name || row.provider || row.score || row.publicApi !== null);
}

export function useNewRankingRows(boardId: string) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, RowDraft>>(() => new Map());
  const dirty = [...drafts.values()].some(hasNewRowInput);
  useUnsavedWarning(dirty);

  function change(patch: Partial<RowDraft>) {
    setDrafts(previous => new Map(previous).set(boardId, { ...(previous.get(boardId) ?? empty), ...patch }));
  }

  function discard(id: string) {
    setDrafts(previous => {
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  }

  return { drafts, dirty, active: drafts.get(boardId), change, open: () => change({}), discard };
}

interface NewRankingRowProps {
  metric: string;
  draft: RowDraft;
  onChange: (patch: Partial<RowDraft>) => void;
  onAdd: (row: RankedModel) => void;
  onCancel: () => void;
}

export function NewRankingRow({ metric, draft, onChange, onAdd, onCancel }: NewRankingRowProps) {
  const { name, provider, score, publicApi } = draft;
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanProvider = provider.trim();
    if (!cleanName || !cleanProvider) {
      setError("请填写模型名称和厂商。");
      return;
    }
    const parsed = parseRankingInput("score", score, undefined);
    if ("error" in parsed || parsed.value === null) {
      setError("error" in parsed ? parsed.error : "请填写有效分数。");
      return;
    }
    onAdd({ name: cleanName, provider: cleanProvider, score: parsed.value, cost: null, publicApi });
  }

  return <form id="studio-new-row-form" aria-label="新增模型" onSubmit={submit} noValidate>
    <div className={fieldStyles.metaGrid}>
      <label className={fieldStyles.field}>模型名称
        <input id="studio-new-row-name" value={name} maxLength={MODEL_LABEL_MAX_LENGTH} autoFocus
          onChange={event => onChange({ name: event.currentTarget.value })} />
      </label>
      <div className={fieldStyles.field}>
        <label htmlFor="studio-new-row-provider">厂商</label>
        <ProviderCapsuleField id="studio-new-row-provider" value={provider} maxLength={60} onChange={provider => onChange({ provider })} />
      </div>
      <label className={fieldStyles.field}>{metric}
        <input id="studio-new-row-score" type="number" step="any" value={score}
          onChange={event => onChange({ score: event.currentTarget.value })} />
      </label>
      <label className={fieldStyles.field}>公开 API
        <select id="studio-new-row-api" value={publicApi === null ? "null" : String(publicApi)}
          onChange={event => onChange({ publicApi: event.target.value === "null" ? null : event.target.value === "true" })}>
          <option value="null">未标注</option>
          <option value="true">公开 API</option>
          <option value="false">无公开 API</option>
        </select>
      </label>
    </div>
    {error && <p id="studio-new-row-error" className={styles.error} role="alert">{error}</p>}
    <div className={fieldStyles.toolRow}>
      <button type="submit" id="studio-new-row-submit" className={styles.presetApplyBtn}>加入榜单</button>
      <button type="button" id="studio-new-row-cancel" className={styles.chipBtn} onClick={onCancel}>取消</button>
    </div>
  </form>;
}
