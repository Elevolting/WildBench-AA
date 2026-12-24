import { useState } from "react";
import type { MatrixDraft } from "../../../shared/matrix-document";
import { readPublicMeasurements, type PublicMeasurement } from "../../../shared/matrix-public-sources";
import styles from "./work-hub.module.css";

export const sourceApply = "work-public-source-apply";

export function PublicSourceEditor({ data, update, mark }: {
  data: MatrixDraft;
  update: (draft: MatrixDraft) => void;
  mark: (id: string, bad: boolean) => void;
}) {
  const [rowId, setRow] = useState("");
  const [columnId, setColumn] = useState("");
  const [pending, setPending] = useState<PublicMeasurement>();
  const [issue, setIssue] = useState("");
  const { rowIds, columnIds, publicMeasurements = [], spec } = data;
  if (!rowIds || !columnIds) return <p>此旧稿没有稳定行列标识，无法关联公开出处。</p>;
  const row = spec.rows[rowIds.indexOf(rowId)];
  const j = columnIds.indexOf(columnId);
  const raw = row?.values[j];
  const selected = (c: PublicMeasurement) => c.rowId === rowId && c.columnId === columnId;
  const existing = publicMeasurements.find(selected);
  const entry = pending ?? existing ?? { rowId, columnId, dataset: "", datasetVersion: "", sourceUrl: "", handEdited: false };
  function edit(change: Partial<PublicMeasurement>) {
    setPending({ ...entry, ...change });
    setIssue("");
    mark(sourceApply, true);
  }
  function apply(remove: boolean) {
    try {
      const retained = publicMeasurements.filter(c => !selected(c));
      if (!remove) {
        if (!pending || raw == null) throw new TypeError("请先补全该格的测量值。");
        retained.push({ ...pending, dataset: pending.dataset.trim(), datasetVersion: pending.datasetVersion.trim(),
          sourceUrl: pending.sourceUrl.trim() });
      }
      const next = readPublicMeasurements(retained, rowIds, columnIds);
      update({ ...data, publicMeasurements: next.length ? next : undefined });
      setPending(undefined);
      setIssue("");
      mark(sourceApply, false);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "出处无效。");
    }
  }
  return <section className={styles.fields} aria-label="公开测量出处">
    <h3>公开测量出处 · 已登记 {publicMeasurements.length} 格</h3>
    <p>只登记允许公开的 HTTPS 引用。发布仅收录上榜行的有效计分值，不读取作品备注或素材。添加后作品文件升级到格式 2，旧版无法编辑，请先备份。</p>
    <label>模型行
      <select id="work-public-source-row" value={rowId} disabled={!!pending} onChange={e => setRow(e.target.value)}>
        <option value="">选择模型行</option>
        {rowIds.map((id, i) => <option key={id} value={id}>{spec.rows[i].name} · {id}</option>)}
      </select>
    </label>
    <label>指标列
      <select id="work-public-source-column" value={columnId} disabled={!!pending} onChange={e => setColumn(e.target.value)}>
        <option value="">选择指标列</option>
        {columnIds.map((id, i) => <option key={id} value={id}>{spec.measures[i].label} · {id}</option>)}
      </select>
    </label>
    {row && j >= 0 && <>
      <p>原值：{raw ?? "缺测"} · {existing ? "已登记" : "未记录公开出处"}</p>
      <label>数据集<input id="work-public-source-dataset" value={entry.dataset}
        onChange={e => edit({ dataset: e.target.value })} /></label>
      <label>数据集版本<input id="work-public-source-version" value={entry.datasetVersion}
        onChange={e => edit({ datasetVersion: e.target.value })} /></label>
      <label>公开引用<input id="work-public-source-url" type="url" placeholder="https://" value={entry.sourceUrl}
        onChange={e => edit({ sourceUrl: e.target.value })} /></label>
      <label><input type="checkbox" id="work-public-source-edited" checked={entry.handEdited}
        onChange={e => edit({ handEdited: e.target.checked })} /> 此测量值经过手改</label>
      <div className={styles.inline}>
        <button type="button" id={sourceApply} disabled={!pending} onClick={e => {
          if (e.detail < 2) apply(false);
        }}>确认可公开并应用到草稿</button>
        {existing && <button type="button" id="work-public-source-remove" disabled={!!pending}
          onClick={e => { if (e.detail < 2) apply(true); }}>从草稿移除此出处</button>}
      </div>
      {pending && <p role="status">出处尚未应用。请确认后再保存作品，或撤销本次输入。</p>}
      {issue && <p role="alert">{issue}</p>}
    </>}
  </section>;
}
