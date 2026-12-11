"use client";

import { modelBrand } from "./model-brand";
import { applyMeasurement, preserveMeasurement } from "./score-measurement";
import { type ChangeEvent, useState } from "react";
import { ArrowDownWideNarrow, ClipboardPaste, GripVertical, ImagePlus, Plus, RotateCcw, Trash2, X } from "lucide-react";

import { fileToLogoDataUrl, getCustomLogo, removeCustomLogo, setCustomLogo, useCustomProviders } from "./custom-logos";
import { downloadJson } from "./download-json";
import { formatPasteReport, parsePastedTable, pastedLeaderboard, pasteNeedsDirection, type PasteNumberFormat } from "./leaderboard-store";
import { ModelLabelEditor } from "./model-label-editor";
import { ModelCapsuleEditor } from "./model-capsule-editor";
import { ProviderCapsuleField } from "./provider-capsule-picker";
import { collectCustomEfforts } from "./model-label";
import { modelColorOverride, useModelColors } from "./model-colors";
import { PasteNumberFormatField } from "./paste-number-format";
import { PasteScoreMappingField, usePasteError, usePasteScoreMapping, type PasteErrorField } from "./paste-score-mapping";
import { compareMetric, providerBrand, RANKING_MODEL_LIMIT, serializeLeaderboardBackup, type RankedModel, type RankingDataset, type SortDirection } from "./model-ranking";
import { moveRankingRow, useRankingDrag } from "./ranking-reorder";
import styles from "./builder.module.css";
import motion from "./motion.module.css";

interface EditableRow {
  id: string;
  rowId?: string;
  customColor?: string;
  hidden?: boolean;
  name: string;
  provider: string;
  score: string;
  cost: string;
  endpoint?: string;
  serviceTier?: string;
  taskMinutes?: string;
  publicApi: "true" | "false" | "null";
  featured: boolean | undefined;
  ci?: number;
  votes?: number;
  originalMeasurement?: RankedModel["originalMeasurement"];
}

let nextRowId = 0;

function toEditableRows(models: RankedModel[]): EditableRow[] {
  return models.map((model) => ({
    id: `row-${nextRowId++}`,
    rowId: model.rowId,
    customColor: model.customColor,
    hidden: model.hidden,
    name: model.name,
    provider: model.provider,
    score: String(model.score),
    cost: model.cost === null ? "" : String(model.cost),
    endpoint: model.endpoint,
    serviceTier: model.serviceTier,
    taskMinutes: model.taskMinutes === undefined ? undefined : String(model.taskMinutes),
    publicApi: model.publicApi === null ? "null" : model.publicApi ? "true" : "false",
    featured: model.featured,
    ci: model.ci,
    votes: model.votes,
    originalMeasurement: model.originalMeasurement,
  }));
}

function hasModelData({ name, provider, score }: EditableRow): boolean {
  return Boolean(name.trim() || provider.trim() || score.trim());
}

function parseEditableRows(rows: EditableRow[], dataset: RankingDataset): RankedModel[] {
  const result: RankedModel[] = [];
  const originalRows = new Map(dataset.models.map(model => [model.rowId, model]));
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const name = row.name.trim();
    const provider = row.provider.trim();
    if (!hasModelData(row)) continue;
    if (!name) throw new Error(`第 ${index + 1} 行缺少模型名称。`);
    if (!provider) throw new Error(`第 ${index + 1} 行（${name}）缺少厂商名称。`);
    const score = Number(row.score.trim());
    if (!row.score.trim() || !Number.isFinite(score)) {
      throw new Error(`第 ${index + 1} 行（${name}）的分数必须是有效数字。`);
    }
    const costRaw = row.cost.trim();
    let cost: number | null = null;
    if (costRaw !== "") {
      const costNumber = costRaw.replace(/^\$/, "").trim();
      const parsedCost = Number(costNumber);
      if (!costNumber || !Number.isFinite(parsedCost) || parsedCost < 0) {
        throw new Error(`第 ${index + 1} 行（${name}）的成本必须是非负数字或留空。`);
      }
      cost = parsedCost;
    }
    const minutes = row.taskMinutes?.trim();
    if (minutes && (!Number.isFinite(Number(minutes)) || Number(minutes) < 0)) {
      throw new RangeError(`第 ${index + 1} 行（${name}）的每任务耗时必须是非负数字或留空。`);
    }
    const publicApi = row.publicApi === "null" ? null : row.publicApi === "true";
    const next: RankedModel = {
      ...(row.rowId === undefined ? {} : { rowId: row.rowId }),
      ...(row.customColor === undefined ? {} : { customColor: row.customColor }),
      ...(row.hidden === undefined ? {} : { hidden: row.hidden }),
      name,
      provider,
      score,
      cost,
      publicApi,
      ...(row.endpoint?.trim() ? { endpoint: row.endpoint.trim() } : {}),
      ...(row.serviceTier?.trim() ? { serviceTier: row.serviceTier.trim() } : {}),
      ...(minutes ? { taskMinutes: Number(minutes) } : {}),
      ...(row.featured === undefined ? {} : { featured: row.featured }),
      ...(row.ci !== undefined ? { ci: row.ci } : {}),
      ...(row.votes !== undefined ? { votes: row.votes } : {}),
    };
    const original = row.rowId === undefined ? undefined : originalRows.get(row.rowId);
    result.push(row.originalMeasurement ? applyMeasurement(next, row.originalMeasurement)
      : original ? preserveMeasurement(original, next, dataset) : next);
  }
  if (!result.length) {
    throw new Error("榜单至少需要保留 1 条有效模型数据。");
  }
  return result;
}

export function LeaderboardEditor({
  dataset,
  customColors,
  onSave,
  onClose,
}: {
  dataset: RankingDataset;
  customColors: Record<string, string>;
  onSave: (nextDataset: RankingDataset, nextColors: Record<string, string>) => Promise<void>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(dataset.title);
  const [metric, setMetric] = useState(dataset.metric);
  const [sortDirection, setSortDirection] = useState<SortDirection>(dataset.sortDirection ?? "desc");
  const [displayOrder, setDisplayOrder] = useState(dataset.displayOrder);
  const [studioPreview, setStudioPreview] = useState(dataset.studioPreview);
  const [costLabel, setCostLabel] = useState(dataset.costLabel ?? "每任务成本（USD）");
  const [source, setSource] = useState(dataset.source);
  const [sourceUrl, setSourceUrl] = useState(dataset.sourceUrl);
  const [baseRows] = useState(() => toEditableRows(dataset.models));
  const [rows, setRows] = useState(baseRows);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const customEfforts = collectCustomEfforts(rows);
  const [colors, setColors] = useState<Record<string, string>>(() => ({ ...customColors }));
  const { colors: modelColors } = useModelColors();
  const [pasteText, setPasteText] = useState("");
  const [pasteNumberFormat, setPasteNumberFormat] = useState<PasteNumberFormat>("decimal-point");
  const pasteError = usePasteError("editor");
  const pasteScore = usePasteScoreMapping({ boardId: "overview", text: pasteText, format: pasteNumberFormat, metric });
  const [pasteOpen, setPasteOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [failedSave, setFailedSave] = useState(false);
  const [saving, setSaving] = useState(false);
  const drag = useRankingDrag(saving ? undefined : moveRows);
  useCustomProviders();

  const activeProviders = [...new Set(rows.map((row) => row.provider.trim()).filter(Boolean))];
  const selectedRow = rows.find((row) => row.id === selectedRowId) ?? rows[0];
  const capsuleModels = rows.map((row, index) => ({
    key: row.id,
    name: row.name || `新条目 ${index + 1}`,
    provider: row.provider,
  }));

  async function handleLogoUpload(providerName: string, event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    try {
      const dataUrl = await fileToLogoDataUrl(file);
      setCustomLogo(providerName, dataUrl);
      setFeedback(`已为「${providerName}」设置自定义 Logo，保存或关闭后全站图表同步生效。`);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  function updateRow(id: string, patch: Partial<EditableRow>) {
    setRows((previous) => previous.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function addRow() {
    const id = `row-${nextRowId++}`;
    setRows((previous) => [
      ...previous,
      {
        id,
        name: "",
        provider: "",
        score: "",
        cost: "",
        publicApi: "null",
        featured: undefined,
      },
    ]);
    setSelectedRowId(id);
  }

  function removeRow(id: string) {
    setRows((previous) => previous.filter((row) => row.id !== id));
  }

  function sortRowsByScore() {
    setDisplayOrder(undefined);
    const unranked = sortDirection === "asc" ? Infinity : -Infinity;
    const scoreOf = (row: EditableRow) => row.score.trim() && Number.isFinite(Number(row.score)) ? Number(row.score) : unranked;
    setRows((previous) => [...previous].sort((a, b) => compareMetric(scoreOf(a), scoreOf(b), sortDirection)));
  }

  function moveRows(from: string, to: string) {
    if (from === to || !rows.some(row => row.id === from) || !rows.some(row => row.id === to)) return;
    setRows(previous => moveRankingRow(previous, previous.findIndex(row => row.id === from), previous.findIndex(row => row.id === to)) ?? previous);
    setDisplayOrder("manual");
  }

  function applyPaste(mode: "replace" | "append") {
    setError("");
    setFeedback("");
    pasteError.clear();
    let errorField: PasteErrorField = "input";
    try {
      const parsed = parsePastedTable(pasteText, pasteNumberFormat, metric, pasteScore.mapping?.selected ?? null, costLabel);
      if ("scoreColumns" in parsed) {
        pasteScore.ask(parsed.scoreColumns, parsed.sourceCostLabel);
        pasteError.show("表头缺少必填列「分数」，请选择源分数列。", "score-column");
        return;
      }
      const existingIds = new Set(rows.map(row => row.rowId));
      const baseModels = mode === "append" ? dataset.models.filter(row => existingIds.has(row.rowId)) : dataset.models;
      if (mode === "append") {
        const draftCount = rows.filter(hasModelData).length;
        if (draftCount + parsed.models.length > RANKING_MODEL_LIMIT) {
          throw new RangeError(`当前草稿已有 ${draftCount} 条模型，追加 ${parsed.models.length} 条将超过 ${RANKING_MODEL_LIMIT} 条上限。请减少导入条数或删除草稿中的模型。`);
        }
      }
      if (mode === "replace" && pasteNeedsDirection(parsed, metric) && !pasteScore.mapping?.direction) {
        if (parsed.legacyScoreColumn) pasteScore.askDirection(parsed.legacyScoreColumn, parsed.costLabel ?? null);
        errorField = "score-column-direction";
      }
      const pasted = pastedLeaderboard({ ...dataset, models: baseModels, title, source, sourceUrl, metric, costLabel, sortDirection, displayOrder, studioPreview },
        parsed, mode, pasteScore.mapping?.direction ?? null);
      if (mode === "replace") {
        setRows(toEditableRows(pasted.models));
        setSortDirection(pasted.sortDirection ?? sortDirection);
        setDisplayOrder(pasted.displayOrder);
      } else {
        const imported = toEditableRows(pasted.models.slice(baseModels.length));
        const origins = new Map(pasted.models.slice(0, baseModels.length)
          .map(row => [row.rowId, row.originalMeasurement]));
        setRows(previous => [
          ...previous.map(row => row.originalMeasurement || row.rowId === undefined ? row
            : { ...row, originalMeasurement: origins.get(row.rowId) }),
          ...imported,
        ]);
      }
      setMetric(pasted.metric);
      setCostLabel(pasted.costLabel ?? costLabel);
      setStudioPreview(pasted.studioPreview);
      setTitle(pasted.title);
      setSource(pasted.source);
      setSourceUrl(pasted.sourceUrl);
      setFeedback(`${formatPasteReport(parsed)} 点击「保存并应用」即可更新图表。`);
      setPasteText("");
      pasteScore.reset();
      setPasteOpen(false);
    } catch (issue) {
      pasteError.show(issue instanceof Error ? issue.message : String(issue), errorField);
    }
  }

  function buildDraft(): RankingDataset {
    const cleanTitle = title.trim();
    const cleanMetric = metric.trim();
    const cleanUrl = sourceUrl.trim() || "#";
    if (!cleanTitle) throw new Error("请填写榜单标题。");
    if (!cleanMetric) throw new Error("请填写核心指标名称。");
    if (cleanUrl !== "#" && !/^https?:\/\//i.test(cleanUrl)) {
      throw new Error("来源链接必须以 http:// 或 https:// 开头，无链接请填 #。");
    }
    return {
      ...dataset,
      title: title === dataset.title ? dataset.title : cleanTitle,
      metric: metric === dataset.metric ? dataset.metric : cleanMetric,
      sortDirection: sortDirection === (dataset.sortDirection ?? "desc") ? dataset.sortDirection : sortDirection,
      displayOrder,
      studioPreview,
      source: source === dataset.source ? dataset.source : source.trim() || "自定义榜单",
      sourceUrl: sourceUrl === dataset.sourceUrl ? dataset.sourceUrl : cleanUrl,
      costLabel: costLabel === (dataset.costLabel ?? "每任务成本（USD）") ? dataset.costLabel : costLabel.trim() || undefined,
      models: rows === baseRows ? dataset.models : parseEditableRows(rows, dataset),
    };
  }

  async function handleSave() {
    setError("");
    try {
      const next = buildDraft();
      setSaving(true);
      try {
        await onSave(next, colors);
      } catch (issue) {
        setFailedSave(true);
        throw issue;
      }
      onClose();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setSaving(false);
    }
  }

  function exportDraft() {
    try {
      downloadJson(serializeLeaderboardBackup(buildDraft(), colors), "leaderboard-unsaved.json");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  if (!batchMode) {
    return (
      <ModelCapsuleEditor idPrefix="editor-model-capsule" title="编辑榜单数据"
        models={capsuleModels} selectedKey={selectedRow?.id ?? null} onSelect={setSelectedRowId}
        onClose={onClose} closeDisabled={saving}>
        <div className={styles.toolRow}>
          <button type="button" id="editor-open-batch-table" className={styles.chipBtn} onClick={() => setBatchMode(true)} disabled={saving}>
            打开批量表格
          </button>
          <button type="button" id="editor-open-batch-paste" className={styles.chipBtn} onClick={() => { setPasteOpen(true); setBatchMode(true); }} disabled={saving}>
            粘贴数据
          </button>
          <button type="button" id="editor-capsule-add-row" className={styles.chipBtn} onClick={addRow} disabled={saving}>
            <Plus size={14} /> 添加模型
          </button>
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {selectedRow && <div key={selectedRow.id} className={`${styles.metaGrid} ${motion.detailReveal}`}>
          <div className={styles.field}>
            <span>名称 / 思考档位</span>
            <ModelLabelEditor customEfforts={customEfforts} value={selectedRow.name} rowNumber={rows.indexOf(selectedRow) + 1}
              nameTestId="editor-capsule-name" effortTestId="editor-capsule-effort"
              onCommit={name => updateRow(selectedRow.id, { name })} />
          </div>
          <div className={styles.field}>
            <label htmlFor="editor-capsule-provider">厂商</label>
            <ProviderCapsuleField id="editor-capsule-provider" value={selectedRow.provider} maxLength={60}
              onChange={provider => updateRow(selectedRow.id, { provider })} />
          </div>
          <label className={styles.field}>分数
            <input type="number" step="any" id="editor-capsule-score" value={selectedRow.score}
              onChange={event => updateRow(selectedRow.id, { score: event.currentTarget.value })} />
          </label>
          <label className={styles.field}>成本
            <input type="text" id="editor-capsule-cost" value={selectedRow.cost} placeholder="留空为无"
              onChange={event => updateRow(selectedRow.id, { cost: event.currentTarget.value })} />
          </label>
          <label className={styles.field}>API 端点
            <input id="editor-capsule-endpoint" value={selectedRow.endpoint ?? ""} maxLength={120}
              onChange={event => updateRow(selectedRow.id, { endpoint: event.currentTarget.value })} />
          </label>
          <label className={styles.field}>服务档位
            <input id="editor-capsule-service-tier" value={selectedRow.serviceTier ?? ""} maxLength={60}
              onChange={event => updateRow(selectedRow.id, { serviceTier: event.currentTarget.value })} />
          </label>
          <label className={styles.field}>每任务耗时（分钟）
            <input id="editor-capsule-task-minutes" type="number" min="0" step="any" value={selectedRow.taskMinutes ?? ""}
              onChange={event => updateRow(selectedRow.id, { taskMinutes: event.currentTarget.value })} />
          </label>
          <label className={styles.field}>API 状态
            <select id="editor-capsule-api" value={selectedRow.publicApi}
              onChange={event => updateRow(selectedRow.id, { publicApi: event.currentTarget.value as EditableRow["publicApi"] })}>
              <option value="true">公开 API</option>
              <option value="false">无公开 API</option>
              <option value="null">未标注</option>
            </select>
          </label>
          <label className={styles.field}>精选
            <input type="checkbox" id="editor-capsule-featured" checked={Boolean(selectedRow.featured)}
              onChange={event => updateRow(selectedRow.id, { featured: event.currentTarget.checked })} />
          </label>
          <div className={styles.field}>
            <label htmlFor="editor-capsule-color">行色</label>
            <div className={styles.toolRow}>
              <input id="editor-capsule-color" type="color"
                value={selectedRow.customColor ?? modelColorOverride(selectedRow, modelColors) ?? colors[selectedRow.provider] ?? modelBrand(selectedRow).color}
                onChange={event => updateRow(selectedRow.id, { customColor: event.currentTarget.value })} />
              {selectedRow.customColor !== undefined && <button type="button" id="editor-capsule-reset-color" className={styles.chipBtn}
                onClick={() => updateRow(selectedRow.id, { customColor: undefined })}>恢复行色</button>}
            </div>
          </div>
          <div className={styles.actions}>
            <button type="button" id="editor-capsule-remove-row" className={`${styles.chipBtn} ${styles.dangerBtn}`}
              disabled={rows.length < 2} onClick={() => removeRow(selectedRow.id)}>删除模型</button>
          </div>
        </div>}
        <div className={styles.actions}>
          {failedSave && <button type="button" id="editor-export-unsaved" onClick={exportDraft}>下载未保存稿</button>}
          <button type="button" id="editor-capsule-cancel" onClick={onClose} disabled={saving}>取消</button>
          <button type="button" id="editor-save" className={styles.darkBtn} onClick={handleSave} disabled={saving}>保存并应用</button>
        </div>
      </ModelCapsuleEditor>
    );
  }

  return (
    <div className={styles.editorOverlay} role="dialog" aria-modal="true" aria-labelledby="editor-drawer-title">
      <div className={`${styles.editorDrawer} ${motion.detailReveal}`}>
        <div className={styles.editorHead}>
          <div>
            <h2 id="editor-drawer-title">自定义榜单编辑器</h2>
          </div>
          <div className={styles.toolRow}>
            <button type="button" id="editor-open-model-capsules" className={styles.chipBtn} onClick={() => setBatchMode(false)} disabled={saving}>
              编辑模型
            </button>
            <button type="button" className={styles.iconBtn} onClick={onClose} disabled={saving} aria-label="关闭编辑器">
              <X size={16} /> 关闭
            </button>
          </div>
        </div>

        <div className={styles.editorBody}>
          {error && <p className={styles.error} role="alert">{error}</p>}
          {feedback && (
            <div id="editor-paste-feedback" className={styles.notice} role="status">
              <span>{feedback}</span>
              <button type="button" className={styles.chipBtn} onClick={() => setFeedback("")}>知道了</button>
            </div>
          )}

          <section className={styles.editorSection}>
            <h3>榜单元信息</h3>
            <div className={styles.metaGrid}>
              <label className={styles.field}>
                榜单标题
                <input id="editor-title" type="text" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} />
              </label>
              <label className={styles.field}>
                核心指标名称
                <input id="editor-metric" type="text" value={metric} onChange={(event) => setMetric(event.target.value)} maxLength={50} />
              </label>
              <label className={styles.field}>
                排名方向
                <select id="editor-sort-direction" value={sortDirection}
                  onChange={(event) => setSortDirection(event.target.value === "asc" ? "asc" : "desc")}>
                  <option value="desc">越高越好</option>
                  <option value="asc">越低越好</option>
                </select>
              </label>
              <label className={styles.field}>
                成本 / 价格维度名称
                <input id="editor-cost-label" type="text" value={costLabel} onChange={(event) => setCostLabel(event.target.value)} maxLength={60} placeholder="如 每任务成本（USD） / Latency (ms)" />
              </label>
              <label className={styles.field}>
                数据来源说明
                <input id="editor-source" type="text" value={source} onChange={(event) => setSource(event.target.value)} maxLength={160} />
              </label>
              <label className={styles.field}>
                来源链接（无链接填 #）
                <input id="editor-source-url" type="text" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} maxLength={2048} />
              </label>
            </div>
          </section>

          <section className={styles.editorSection}>
            <h3>
              <span>批量粘贴表格（Excel / 飞书 / CSV / Markdown）</span>
              <button type="button" id="editor-toggle-paste" className={styles.chipBtn} aria-expanded={pasteOpen} onClick={() => setPasteOpen((open) => !open)}>
                <ClipboardPaste size={14} /> {pasteOpen ? "收起粘贴区" : "展开批量粘贴"}
              </button>
            </h3>
            {pasteOpen && (
              <div className={`${motion.stackedContent} ${motion.detailReveal}`}>
                <textarea
                  id="editor-paste-input"
                  className={styles.pasteBox}
                  value={pasteText}
                  aria-label="粘贴表格"
                  aria-invalid={pasteError.errorFor("input") ? true : undefined}
                  aria-describedby={pasteError.errorFor("input")}
                  onChange={(event) => { setPasteText(event.target.value); pasteScore.reset(); pasteError.clear(); }}
                  placeholder={"直接粘贴 Excel/CSV/Markdown 表格，列顺序：模型名, 厂商, 分数, 成本(可选), 公开API(可选)\n例如：\nClaude Fable 5.2 (max)\tAnthropic\t65\t26.54\ttrue\nGPT-6.2 Astra (max)\tOpenAI\t62\t4.00\ttrue"}
                />
                <PasteNumberFormatField id="editor-paste-number-format" value={pasteNumberFormat}
                  onChange={format => { setPasteNumberFormat(format); pasteScore.reset(); pasteError.clear(); }} />
                {pasteError.message && <p id={pasteError.id} className={styles.error} role="alert">{pasteError.message}</p>}
                {pasteScore.mapping && <PasteScoreMappingField id="editor-paste-score-column" mapping={pasteScore.mapping}
                  currentDirection={sortDirection} currentCostLabel={costLabel || "每任务成本（USD）"} scoreSuffix=""
                  columnError={pasteError.errorFor("score-column")} directionError={pasteError.errorFor("score-column-direction")}
                  onChange={column => { pasteScore.choose(column); pasteError.clear(); }}
                  onDirection={direction => { pasteScore.chooseDirection(direction); pasteError.clear(); }} />}
                <div className={styles.toolRow}>
                  <button type="button" id="editor-paste-replace" className={styles.chipBtn} onClick={() => applyPaste("replace")}>
                    覆盖当前模型列表
                  </button>
                  <button type="button" id="editor-paste-append" className={styles.chipBtn} onClick={() => applyPaste("append")}>
                    追加到列表末尾
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className={styles.editorSection}>
            <h3>
              <span>模型数据表（共 {rows.length} 条）</span>
              <span className={styles.toolRow}>
                {rows.some(({ customColor }) => customColor !== undefined) && (
                  <button type="button" id="editor-reset-model-colors" className={styles.chipBtn}
                    onClick={() => setRows((current) => current.map(row => ({ ...row, customColor: undefined })))}>
                    <RotateCcw size={14} /> 重置本榜行色
                  </button>
                )}
                <button type="button" id="editor-sort-score" className={styles.chipBtn} onClick={sortRowsByScore}>
                  <ArrowDownWideNarrow size={14} /> {sortDirection === "asc" ? "按数值升序" : "按数值降序"}
                </button>
                <button type="button" id="editor-add-row" className={styles.chipBtn} onClick={addRow}>
                  <Plus size={14} /> 添加模型
                </button>
              </span>
            </h3>
            <div className={styles.editorTableWrap}>
              <table className={styles.editorTable} data-ranking-drag-zone>
                <thead>
                  <tr>
                    <th style={{ width: 32 }}>序</th>
                    <th style={{ width: "25%" }}>名称 / 思考档位</th>
                    <th style={{ width: "18%" }}>厂商（自动匹配配色/Logo）</th>
                    <th style={{ width: "8%" }}>行色</th>
                    <th style={{ width: "13%" }}>分数</th>
                    <th id="editor-secondary-column" style={{ width: "13%" }}>{costLabel.trim() || "每任务成本（USD）"}</th>
                    <th style={{ width: "13%" }}>API 状态</th>
                    <th style={{ width: "5%" }}>精选</th>
                    <th style={{ width: "5%" }}>删</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={row.id} {...drag.rowProps(row.id)}>
                      <td><button type="button" className={styles.rankingReorderHandle} {...drag.handleProps(row.id)} disabled={saving || rows.length < 2}
                        aria-label={`拖动第 ${index + 1} 行，或按方向键移动`}
                        onKeyDown={event => {
                          const target = event.key === "ArrowUp" ? rows[index - 1] : event.key === "ArrowDown" ? rows[index + 1] : undefined;
                          if (!target) return;
                          event.preventDefault();
                          moveRows(row.id, target.id);
                        }}><GripVertical size={15} aria-hidden="true" /></button></td>
                      <td>
                        <ModelLabelEditor
                          customEfforts={customEfforts}
                          value={row.name}
                          rowNumber={index + 1}
                          nameTestId={`editor-model-name-${index}`}
                          effortTestId={`editor-model-effort-${index}`}
                          onCommit={(name) => updateRow(row.id, { name })}
                        />
                      </td>
                      <td>
                        <ProviderCapsuleField id={`editor-model-provider-${index}`} ariaLabel="厂商"
                          value={row.provider} maxLength={60} compact onChange={provider => updateRow(row.id, { provider })} />
                      </td>
                      <td>
                        <input type="color" id={`editor-model-color-${index}`}
                          aria-label={`第 ${index + 1} 行模型颜色`}
                          value={row.customColor ?? modelColorOverride(row, modelColors) ?? colors[row.provider] ?? modelBrand(row).color}
                          onChange={(event) => updateRow(row.id, { customColor: event.currentTarget.value })}
                          style={{ width: 26, height: 24, padding: 1, cursor: "pointer" }} />
                        {row.customColor !== undefined && (
                          <button type="button" id={`editor-reset-model-color-${index}`} className={styles.chipBtn}
                            aria-label={`重置第 ${index + 1} 行模型颜色`}
                            onClick={() => updateRow(row.id, { customColor: undefined })}>
                            <RotateCcw size={12} />
                          </button>
                        )}
                      </td>
                      <td>
                        <input
                          type="number"
                          step="any"
                          aria-label="分数"
                          value={row.score}
                          onChange={(event) => updateRow(row.id, { score: event.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          aria-labelledby="editor-secondary-column"
                          value={row.cost}
                          onChange={(event) => updateRow(row.id, { cost: event.target.value })}
                          placeholder="留空为无"
                        />
                      </td>
                      <td>
                        <select
                          aria-label="API 状态"
                          value={row.publicApi}
                          onChange={(event) => updateRow(row.id, { publicApi: event.target.value as EditableRow["publicApi"] })}
                        >
                          <option value="true">公开 API</option>
                          <option value="false">无公开 API</option>
                          <option value="null">未标注</option>
                        </select>
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <input
                          type="checkbox"
                          aria-label="精选"
                          checked={Boolean(row.featured)}
                          onChange={(event) => updateRow(row.id, { featured: event.target.checked })}
                        />
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <button type="button" className={`${styles.chipBtn} ${styles.dangerBtn}`} onClick={() => removeRow(row.id)} aria-label={`删除 ${row.name || "该行"}`}>
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {activeProviders.length > 0 && (
            <section className={styles.editorSection}>
              <h3>
                <span>自定义厂商配色与 Logo（点击色块改色，点击上传自定义 Logo）</span>
                {Object.keys(colors).length > 0 && (
                  <button type="button" className={styles.chipBtn} onClick={() => setColors({})}>
                    <RotateCcw size={13} /> 恢复默认厂商色
                  </button>
                )}
              </h3>
              <div className={styles.colorSwatches}>
                {activeProviders.map((provider) => {
                  const brand = providerBrand(provider);
                  const resolved = colors[provider] ?? brand.color;
                  const hasCustomLogo = Boolean(getCustomLogo(provider));
                  return (
                    <div key={provider} className={styles.colorChip}>
                      <input
                        type="color"
                        aria-label={`${provider} 品牌色`}
                        value={resolved}
                        onChange={(event) => setColors((previous) => ({ ...previous, [provider]: event.target.value }))}
                      />
                      {brand.logo && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={brand.logo} alt="" width={16} height={16} className={styles.logoPreview} />
                      )}
                      <span>{provider}</span>
                      <label className={styles.logoUploadBtn} title={`为 ${provider} 上传自定义 Logo`}>
                        <ImagePlus size={12} />
                        <span>{hasCustomLogo ? "更换" : "传 Logo"}</span>
                        <input
                          type="file"
                          accept="image/png,image/svg+xml,image/jpeg,image/webp"
                          onChange={(event) => void handleLogoUpload(provider, event)}
                          hidden
                        />
                      </label>
                      {hasCustomLogo && (
                        <button
                          type="button"
                          className={styles.logoResetBtn}
                          onClick={() => removeCustomLogo(provider)}
                          title="恢复默认 Logo"
                          aria-label={`移除 ${provider} 自定义 Logo`}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <div className={styles.editorFoot}>
          <span className={styles.scoreCaption}>修改将自动保存在本机浏览器中，并可随时导出为 JSON 或 PNG。</span>
          <div className={styles.actions}>
            {failedSave && <button type="button" id="editor-export-unsaved" onClick={exportDraft}>下载未保存稿</button>}
            <button type="button" onClick={onClose} disabled={saving}>取消</button>
            <button type="button" id="editor-save" className={styles.darkBtn} onClick={handleSave} disabled={saving}>保存并应用</button>
          </div>
        </div>
      </div>
    </div>
  );
}
