"use client";

import { type ChangeEvent, useState } from "react";
import { ArrowDownWideNarrow, ClipboardPaste, ImagePlus, Plus, RotateCcw, Trash2, X } from "lucide-react";

import { fileToLogoDataUrl, removeCustomLogo, setCustomLogo, useCustomLogos, useCustomProviders } from "./custom-logos";
import { KNOWN_PROVIDERS, parsePastedTable } from "./leaderboard-store";
import { providerBrand, type RankedModel, type RankingDataset } from "./model-ranking";
import styles from "./builder.module.css";

interface EditableRow {
  id: string;
  name: string;
  provider: string;
  score: string;
  cost: string;
  publicApi: "true" | "false" | "null";
  featured: boolean;
  ci?: number | null;
  votes?: number | null;
}

let nextRowId = 0;

function toEditableRows(models: RankedModel[]): EditableRow[] {
  return models.map((model) => ({
    id: `row-${nextRowId++}`,
    name: model.name,
    provider: model.provider,
    score: String(model.score),
    cost: model.cost === null ? "" : String(model.cost),
    publicApi: model.publicApi === null ? "null" : model.publicApi ? "true" : "false",
    featured: Boolean(model.featured),
    ci: model.ci,
    votes: model.votes,
  }));
}

function parseEditableRows(rows: EditableRow[]): RankedModel[] {
  const result: RankedModel[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const name = row.name.trim();
    const provider = row.provider.trim();
    if (!name && !provider && !row.score.trim()) continue;
    if (!name) throw new Error(`第 ${index + 1} 行缺少模型名称。`);
    if (!provider) throw new Error(`第 ${index + 1} 行（${name}）缺少厂商名称。`);
    const score = Number(row.score.trim());
    if (!row.score.trim() || !Number.isFinite(score)) {
      throw new Error(`第 ${index + 1} 行（${name}）的分数必须是有效数字。`);
    }
    const costRaw = row.cost.trim();
    let cost: number | null = null;
    if (costRaw !== "") {
      const parsedCost = Number(costRaw.replace(/^\$/, ""));
      if (!Number.isFinite(parsedCost) || parsedCost < 0) {
        throw new Error(`第 ${index + 1} 行（${name}）的成本必须是非负数字或留空。`);
      }
      cost = parsedCost;
    }
    const publicApi = row.publicApi === "null" ? null : row.publicApi === "true";
    result.push({
      name,
      provider,
      score,
      cost,
      publicApi,
      ...(row.featured ? { featured: true } : {}),
      ...(row.ci !== undefined ? { ci: row.ci } : {}),
      ...(row.votes !== undefined ? { votes: row.votes } : {}),
    } as RankedModel);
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
  onSave: (nextDataset: RankingDataset, nextColors: Record<string, string>) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(dataset.title);
  const [metric, setMetric] = useState(dataset.metric);
  const [costLabel, setCostLabel] = useState(dataset.costLabel ?? "每任务成本（USD）");
  const [source, setSource] = useState(dataset.source);
  const [sourceUrl, setSourceUrl] = useState(dataset.sourceUrl);
  const [rows, setRows] = useState<EditableRow[]>(() => toEditableRows(dataset.models));
  const [colors, setColors] = useState<Record<string, string>>(() => ({ ...customColors }));
  const [pasteText, setPasteText] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const customLogos = useCustomLogos();
  const customProviders = useCustomProviders();
  const allProviderOptions = [...new Set([...Object.keys(customProviders), ...KNOWN_PROVIDERS])];

  const activeProviders = [...new Set(rows.map((row) => row.provider.trim()).filter(Boolean))];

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
        provider: "OpenAI",
        score: "50",
        cost: "",
        publicApi: "true",
        featured: true,
      },
    ]);
  }

  function removeRow(id: string) {
    setRows((previous) => previous.filter((row) => row.id !== id));
  }

  function sortRowsByScore() {
    setRows((previous) =>
      [...previous].sort((a, b) => (Number(b.score) || -Infinity) - (Number(a.score) || -Infinity)),
    );
  }

  function applyPaste(mode: "replace" | "append") {
    setError("");
    setFeedback("");
    try {
      const parsed = parsePastedTable(pasteText);
      const nextRows = toEditableRows(parsed.models);
      setRows((previous) => (mode === "replace" ? nextRows : [...previous, ...nextRows]));
      const warningText = parsed.warnings.length ? `（跳过 ${parsed.warnings.length} 行异常）` : "";
      setFeedback(`已解析 ${parsed.models.length} 条模型数据${warningText}，点击右下角「保存并应用」即可更新图表。`);
      setPasteText("");
      setPasteOpen(false);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  function handleSave() {
    setError("");
    try {
      const cleanTitle = title.trim();
      const cleanMetric = metric.trim();
      const cleanSource = source.trim() || "自定义榜单";
      const cleanUrl = sourceUrl.trim() || "#";
      if (!cleanTitle) throw new Error("请填写榜单标题。");
      if (!cleanMetric) throw new Error("请填写核心指标名称。");
      if (cleanUrl !== "#" && !/^https?:\/\//i.test(cleanUrl)) {
        throw new Error("来源链接必须以 http:// 或 https:// 开头，无链接请填 #。");
      }
      const models = parseEditableRows(rows);
      const cleanCostLabel = costLabel.trim();
      onSave(
        {
          title: cleanTitle,
          metric: cleanMetric,
          source: cleanSource,
          sourceUrl: cleanUrl,
          ...(cleanCostLabel ? { costLabel: cleanCostLabel } : {}),
          models,
        },
        colors,
      );
      onClose();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  return (
    <div className={styles.editorOverlay} role="dialog" aria-modal="true" aria-labelledby="editor-drawer-title">
      <div className={styles.editorDrawer}>
        <div className={styles.editorHead}>
          <div>
            <h2 id="editor-drawer-title">自定义榜单编辑器</h2>
          </div>
          <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="关闭编辑器">
            <X size={16} /> 关闭
          </button>
        </div>

        <div className={styles.editorBody}>
          {error && <p className={styles.error} role="alert">{error}</p>}
          {feedback && (
            <div className={styles.notice}>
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
                成本 / 价格维度名称
                <input id="editor-cost-label" type="text" value={costLabel} onChange={(event) => setCostLabel(event.target.value)} maxLength={60} placeholder="如 每任务成本（USD） / 参考售价（USD）" />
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
              <button type="button" id="editor-toggle-paste" className={styles.chipBtn} onClick={() => setPasteOpen((open) => !open)}>
                <ClipboardPaste size={14} /> {pasteOpen ? "收起粘贴区" : "展开批量粘贴"}
              </button>
            </h3>
            {pasteOpen && (
              <>
                <textarea
                  id="editor-paste-input"
                  className={styles.pasteBox}
                  value={pasteText}
                  onChange={(event) => setPasteText(event.target.value)}
                  placeholder={"直接粘贴 Excel/CSV/Markdown 表格，列顺序：模型名, 厂商, 分数, 成本(可选), 公开API(可选)\n例如：\nClaude Fable 5.2 (max)\tAnthropic\t65\t26.54\ttrue\nGPT-6.2 Astra (max)\tOpenAI\t62\t4.00\ttrue"}
                />
                <div className={styles.toolRow}>
                  <button type="button" id="editor-paste-replace" className={styles.chipBtn} onClick={() => applyPaste("replace")}>
                    覆盖当前模型列表
                  </button>
                  <button type="button" id="editor-paste-append" className={styles.chipBtn} onClick={() => applyPaste("append")}>
                    追加到列表末尾
                  </button>
                </div>
              </>
            )}
          </section>

          <section className={styles.editorSection}>
            <h3>
              <span>模型数据表（共 {rows.length} 条）</span>
              <span className={styles.toolRow}>
                <button type="button" id="editor-sort-score" className={styles.chipBtn} onClick={sortRowsByScore}>
                  <ArrowDownWideNarrow size={14} /> 按分数降序
                </button>
                <button type="button" id="editor-add-row" className={styles.chipBtn} onClick={addRow}>
                  <Plus size={14} /> 添加模型
                </button>
              </span>
            </h3>
            <datalist id="known-provider-list">
              {allProviderOptions.map((provider) => <option key={provider} value={provider} />)}
            </datalist>
            <div className={styles.editorTableWrap}>
              <table className={styles.editorTable}>
                <thead>
                  <tr>
                    <th style={{ width: "30%" }}>模型名称</th>
                    <th style={{ width: "21%" }}>厂商（自动匹配配色/Logo）</th>
                    <th style={{ width: "13%" }}>分数</th>
                    <th style={{ width: "13%" }}>成本 (USD)</th>
                    <th style={{ width: "13%" }}>API 状态</th>
                    <th style={{ width: "5%" }}>精选</th>
                    <th style={{ width: "5%" }}>删</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <input
                          type="text"
                          aria-label="模型名称"
                          value={row.name}
                          onChange={(event) => updateRow(row.id, { name: event.target.value })}
                          placeholder="如 GPT-6.2 Astra (max)"
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          list="known-provider-list"
                          aria-label="厂商"
                          value={row.provider}
                          onChange={(event) => updateRow(row.id, { provider: event.target.value })}
                          placeholder="输入或选择厂商"
                        />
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
                          aria-label="成本"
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
                          checked={row.featured}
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
                  const hasCustomLogo = Boolean(customLogos[provider]);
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
            <button type="button" onClick={onClose}>取消</button>
            <button type="button" id="editor-save" className={styles.darkBtn} onClick={handleSave}>保存并应用</button>
          </div>
        </div>
      </div>
    </div>
  );
}
