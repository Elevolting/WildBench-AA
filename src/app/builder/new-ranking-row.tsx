import { useState, type FormEvent } from "react";
import { MODEL_LABEL_MAX_LENGTH } from "./model-label";
import type { RankedModel } from "./model-ranking";
import { ProviderCapsuleField } from "./provider-capsule-picker";
import styles from "./builder.module.css";

interface NewRankingRowProps {
  metric: string;
  onAdd: (row: RankedModel) => void;
  onCancel: () => void;
}

export function NewRankingRow({ metric, onAdd, onCancel }: NewRankingRowProps) {
  const [name, setName] = useState("");
  const [provider, setProvider] = useState("");
  const [score, setScore] = useState("");
  const [publicApi, setPublicApi] = useState<boolean | null>(null);
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanProvider = provider.trim();
    if (!cleanName || !cleanProvider) {
      setError("请填写模型名称和厂商。");
      return;
    }
    const value = Number(score);
    if (!score.trim() || !Number.isFinite(value) || Math.abs(value) > 1e9) {
      setError("请填写 −10 亿到 10 亿之间的有效分数，可填 0。");
      return;
    }
    onAdd({ name: cleanName, provider: cleanProvider, score: value, cost: null, publicApi });
  }

  return <form id="studio-new-row-form" aria-label="新增模型" onSubmit={submit} noValidate>
    <div className={styles.metaGrid}>
      <label className={styles.field}>模型名称
        <input id="studio-new-row-name" value={name} maxLength={MODEL_LABEL_MAX_LENGTH} autoFocus
          onChange={event => setName(event.target.value)} />
      </label>
      <div className={styles.field}>
        <label htmlFor="studio-new-row-provider">厂商</label>
        <ProviderCapsuleField id="studio-new-row-provider" value={provider} maxLength={60} onChange={setProvider} />
      </div>
      <label className={styles.field}>{metric}
        <input id="studio-new-row-score" type="number" step="any" value={score}
          onChange={event => setScore(event.target.value)} />
      </label>
      <label className={styles.field}>公开 API
        <select id="studio-new-row-api" value={publicApi === null ? "null" : String(publicApi)}
          onChange={event => setPublicApi(event.target.value === "null" ? null : event.target.value === "true")}>
          <option value="null">未标注</option>
          <option value="true">公开 API</option>
          <option value="false">无公开 API</option>
        </select>
      </label>
    </div>
    {error && <p id="studio-new-row-error" className={styles.error} role="alert">{error}</p>}
    <div className={styles.toolRow}>
      <button type="submit" id="studio-new-row-submit" className={styles.presetApplyBtn}>加入榜单</button>
      <button type="button" id="studio-new-row-cancel" className={styles.chipBtn} onClick={onCancel}>取消</button>
    </div>
  </form>;
}
