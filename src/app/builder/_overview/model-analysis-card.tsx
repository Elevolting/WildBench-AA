import { participantCaption } from "../../../shared/participant-display";
import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { hasIdentityChange, hasMeasurementEdit } from "../../../shared/score-measurement";
import type { RankingDataset } from "../../../shared/ranking";
import { ModelAttributionMark } from "../model-attribution-mark";
import motion from "../motion.module.css";
import { retainDialogEntrance } from "../dialog-entry-motion";
import { isAstraPersistentAnalysis, modelAnalysisIdentity } from "./model-analysis-identity";
import { TierComparisonPanel } from "./tier-comparison-panel";
import { MeasurementHistoryPanel } from "./measurement-history-panel";
import type { PublishedModel } from "./ranking-overview-data";
import styles from "./model-analysis-card.module.css";

export interface AnalysisSelection {
  dataset: RankingDataset;
  model: PublishedModel;
  trigger: HTMLButtonElement;
}

interface Props {
  selection: AnalysisSelection;
  dataset: RankingDataset;
  rows: readonly PublishedModel[];
  ranks: ReadonlyMap<number, number>;
  dismiss: () => void;
}

function EvaluationRecord({ model, rows }: Pick<Props, "rows"> & { model: PublishedModel }) {
  const original = model.originalMeasurement;
  const record = original?.evaluation;
  if (!original || !record) return null;
  const identity = model.originalIdentity ?? model;
  const originalMode = !original.participant && isAstraPersistentAnalysis(identity, record.reasoningEffort);
  const valuesChanged = hasMeasurementEdit(model);
  const identityChanged = hasIdentityChange(model);
  const otherProtocol = rows.some(row => {
    const other = row.originalMeasurement?.evaluation;
    return other && (other.dataset !== record.dataset || other.datasetVersion !== record.datasetVersion ||
      other.task !== record.task);
  });
  return <section id="builder-evaluation" className={styles.record} aria-labelledby="builder-evaluation-heading"
    data-edited={valuesChanged || identityChanged} data-identity-changed={identityChanged} data-values-changed={valuesChanged}>
    <h3 id="builder-evaluation-heading">原始评测记录</h3>
    <p id="builder-evaluation-status">
      {valuesChanged && identityChanged ? "当前数值和配置均已修改" : valuesChanged ? "当前数值已修改"
        : identityChanged ? "当前配置已修改" : "当前数值和配置与原测一致"}
    </p>
    {otherProtocol && <p id="builder-evaluation-scope">本榜包含不同评测口径，分差不能直接解释为模型进步或退步。</p>}
    <dl className={styles.facts}>
      <div><dt>原测分数</dt><dd id="builder-evaluation-score">{original.score}</dd></div>
      <div><dt>原测副轴值</dt><dd id="builder-evaluation-cost">{original.cost ?? "缺测"}</dd></div>
      <div><dt>数据集</dt><dd id="builder-evaluation-dataset">{record.dataset}</dd></div>
      <div><dt>数据集版本</dt><dd id="builder-evaluation-dataset-version">{record.datasetVersion}</dd></div>
      <div><dt>任务</dt><dd id="builder-evaluation-task">{record.task}</dd></div>
      <div><dt>评测日期</dt><dd id="builder-evaluation-date">{record.date}</dd></div>
      <div><dt>来源</dt><dd id="builder-evaluation-source">{original.source}</dd></div>
      <div><dt>样本量</dt><dd id="builder-evaluation-sample-count">{record.sampleCount}</dd></div>
      <div><dt>原测模型</dt><dd id="builder-evaluation-identity">{identity.name} · {identity.provider}</dd></div>
      <div><dt>模型版本</dt><dd id="builder-evaluation-model-version">{record.modelVersion}</dd></div>
      {identity.endpoint && <div><dt>原测端点</dt><dd id="builder-evaluation-endpoint">{identity.endpoint}</dd></div>}
      {record.reasoningEffort && <div><dt>{originalMode ? "原测运行模式" : "原测推理档位"}</dt><dd id="builder-evaluation-effort">{record.reasoningEffort}</dd></div>}
      {identity.serviceTier && <div><dt>原测服务层级</dt><dd id="builder-evaluation-service-tier">{identity.serviceTier}</dd></div>}
      {record.tools && <div><dt>工具 · 版本 · 模式</dt><dd id="builder-evaluation-tools"><ul>
        {record.tools.map(tool => <li key={tool.id}>{tool.id} · {tool.version} · {tool.mode}</li>)}
      </ul></dd></div>}
      {record.seed !== undefined && <div><dt>随机种子</dt><dd id="builder-evaluation-seed">{record.seed}</dd></div>}
      {record.sampleRef && <div><dt>样图编号</dt><dd id="builder-evaluation-sample-ref">{record.sampleRef}</dd></div>}
    </dl>
  </section>;
}

export function ModelAnalysisCard({ selection, dataset, rows, ranks, dismiss }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { model, trigger } = selection;
  // A selection lives only as long as this exact published row and dataset.
  // Never resolve a stale key by name, visible position or another board.
  const current = selection.dataset === dataset && rows.includes(model);
  useLayoutEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    panel.showModal();
    const releaseEntrance = retainDialogEntrance(panel);
    return () => { releaseEntrance(); panel.close(); };
  }, []);
  useLayoutEffect(() => {
    if (!current) dialog.current?.close();
  }, [current]);

  const { name, version, effort, endpoint, serviceTier } = modelAnalysisIdentity(model);
  const persistentMode = isAstraPersistentAnalysis(model, effort);
  const rank = ranks.get(model.score);
  const edited = hasMeasurementEdit(model) || hasIdentityChange(model);
  const secondary = dataset.costLabel ?? "每任务成本（USD）";

  return createPortal(<dialog ref={dialog} id="builder-model-analysis" aria-labelledby="builder-analysis-title"
    className={`${styles.panel} ${motion.dialogEnter}`} data-export-exclude="true"
    data-analysis-key={model.selectionKey} data-row-id={model.rowId}
    onClose={event => {
      if (event.currentTarget.open) return;
      dismiss();
      if (current && trigger.isConnected && document.activeElement === document.body) {
        trigger.focus({ preventScroll: true });
      }
    }}>
    <header className={styles.header}>
      <h2 id="builder-analysis-title">模型分析</h2>
      <button id="builder-analysis-close" type="button" aria-label="关闭模型分析"
        onKeyDown={event => {
          if ((event.key === "Enter" || event.key === " ") && event.repeat) event.preventDefault();
        }}
        onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></button>
    </header>
    {current && <div className={styles.body} tabIndex={model.originalMeasurement?.evaluation ? 0 : undefined}>
      <div className={styles.identity}>
        <span className={styles.mark}><ModelAttributionMark model={model} size={28} /></span>
        <div>
          <h3 id="builder-analysis-name">{name}</h3>
          <p id="builder-analysis-provider">{model.provider}</p>
        </div>
      </div>
      <div className={styles.measure}>
        <p>{dataset.metric} · {dataset.sortDirection === "asc" ? "越低越好" : "越高越好"}</p>
        <div>
          <strong id="builder-analysis-score">{model.score}</strong>
          {rank !== undefined && <span>当前第 <b id="builder-analysis-rank">{rank}</b> 名 / {rows.length} 项</span>}
        </div>
      </div>
      {model.participant && <details id="builder-participant-details"><summary>查看参评成员、角色和档位</summary>
        <p style={{overflowWrap:"anywhere"}}>{participantCaption(model)}</p></details>}
      <dl className={styles.facts}>
        {version && <div><dt>版本（原名标注）</dt><dd id="builder-analysis-version">{version}</dd></div>}
        {endpoint && <div><dt>端点</dt><dd id="builder-analysis-endpoint">{endpoint}</dd></div>}
        {effort && <div><dt>{persistentMode ? "运行模式" : "推理档位"}</dt><dd id="builder-analysis-effort">{effort}</dd></div>}
        {serviceTier && <div><dt>服务层级</dt><dd id="builder-analysis-service-tier">{serviceTier}</dd></div>}
        {(dataset.costLabel || model.cost !== null || rows.some(row => row.cost !== null)) &&
          <div><dt>原表 · {secondary}</dt><dd id="builder-analysis-cost">{model.cost ?? "缺测"}</dd></div>}
      </dl>
      {persistentMode ? <p id="builder-analysis-mode-scope">persistent 是独立运行模式，不参加 low 与 max 的固定档位对照。</p> :
        <TierComparisonPanel model={model} rows={rows} dataset={dataset} />}
      <MeasurementHistoryPanel model={model} rows={rows} dataset={dataset} />
      <EvaluationRecord model={model} rows={rows} />
      <footer className={styles.source}>
        <p>{dataset.title}</p>
        {edited && !model.originalMeasurement?.evaluation && <p>当前配置或数值已编辑。</p>}
        {dataset.source && <p>榜单来源：{dataset.source}</p>}
      </footer>
    </div>}
  </dialog>, document.body);
}
