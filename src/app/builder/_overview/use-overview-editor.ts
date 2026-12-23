import { participantCaption, participantLabelScope, participantSearch } from "../../../shared/participant-display";
import { useProviderLogoWrites } from "../use-provider-logo-writes";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import type { ImportMode } from "../../../shared/ranking-import";
import { mixedSource, retainMeasurement } from "../../../shared/score-measurement";
import { downloadJson } from "../download-json";
import { type EditableRow, parseEditableRows, toEditableRows, toPastedRows } from "./editable-ranking-rows";
import { collectCustomEfforts } from "../model-label";
import { useModelLabelDrafts } from "../_leaderboards/model-label-drafts";
import { compareMetric, type RankingDataset, type RankingProject, type SortDirection } from "../model-ranking";
import { useRankingFile } from "../_leaderboards/ranking-project-file";
import { useRankingPasteDraft } from "../ranking-paste";
import { moveRankingRow } from "../ranking-reorder";
import { parseRankingInput } from "../_leaderboards/ranking-input";
import { useUnsavedWarning } from "../use-unsaved-warning";

export interface OverviewEditorProps {
  board: RankingProject;
  savedDataset: RankingDataset | undefined;
  onSave: (project: RankingProject) => Promise<void>;
  onSaveCopy: (project: RankingProject) => Promise<void>;
  onClose: () => void;
}

export function useOverviewEditor({ board, onSave, onSaveCopy, onClose }: OverviewEditorProps) {
  const serializeFile = useRankingFile();
  const { dataset, customColors } = board;
  const [title, setTitle] = useState(dataset.title);
  const [metric, setMetric] = useState(dataset.metric);
  const [sortDirection, setSortDirection] = useState<SortDirection>(dataset.sortDirection ?? "desc");
  const [studioPreview, setStudioPreview] = useState(dataset.studioPreview);
  const [costLabel, setCostLabel] = useState(dataset.costLabel ?? "每任务成本（USD）");
  const [source, setSource] = useState(dataset.source);
  const [sourceUrl, setSourceUrl] = useState(dataset.sourceUrl);
  const [baseRows] = useState(() => toEditableRows(dataset.models, "row"));
  const [{ rows, displayOrder, selectedRowId }, setTable] = useState({
    rows: baseRows, displayOrder: dataset.displayOrder, selectedRowId: baseRows[0]?.id ?? null,
  });
  const [batchMode, setBatchMode] = useState(false);
  const customEfforts = useMemo(() => collectCustomEfforts(rows), [rows]);
  const [colors, setColors] = useState<Record<string, string>>(() => ({ ...customColors }));
  const paste = useRankingPasteDraft("overview");
  const labels = useModelLabelDrafts("overview");
  const labelRows = useMemo(() => rows.map(row => ({ rowId: row.id, name: row.name, provider: row.provider })), [rows]);
  const currentNameError = () => labels.invalidFor(labelRows);
  const nameErrorIndex = () => currentNameError()?.index;
  const invalidIndex = useSyncExternalStore(labels.drafts.subscribe, nameErrorIndex, nameErrorIndex);
  const invalidName = invalidIndex !== undefined ? currentNameError() : undefined;
  const normalizedSource = source === dataset.source ? dataset.source : source.trim() || "自定义榜单";
  const normalizedUrl = sourceUrl === dataset.sourceUrl ? dataset.sourceUrl : sourceUrl.trim() || "#";
  const normalizedCost = costLabel === (dataset.costLabel ?? "每任务成本（USD）") ? dataset.costLabel : costLabel.trim() || undefined;
  const measured = useMemo(() => dataset.source === mixedSource && dataset.sourceUrl === "#" ? dataset.models :
    dataset.models.map(row => retainMeasurement(row, dataset.source, dataset.sourceUrl)), [dataset]);
  const pasteTarget = useMemo(() => {
    const existingIds = new Set(rows.map(row => row.rowId));
    return {
      ...dataset, title, metric, sortDirection, displayOrder, studioPreview,
      source: normalizedSource, sourceUrl: normalizedUrl, costLabel: normalizedCost,
      models: measured.filter(row => existingIds.has(row.rowId)),
    };
  }, [dataset, title, normalizedSource, normalizedUrl, metric, normalizedCost, sortDirection, displayOrder, studioPreview, rows, measured]);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [failedSave, setFailedSave] = useState(false);
  const logoWrites = useProviderLogoWrites();
  const [savingBoard, setSaving] = useState(false);
  const saving = savingBoard || logoWrites.pending;
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const dirty = Boolean(paste.draft.text.trim()) || title !== dataset.title || source !== dataset.source ||
    sourceUrl !== dataset.sourceUrl || metric !== dataset.metric || costLabel !== (dataset.costLabel ?? "每任务成本（USD）") ||
    sortDirection !== (dataset.sortDirection ?? "desc") || displayOrder !== dataset.displayOrder ||
    studioPreview !== dataset.studioPreview || JSON.stringify(colors) !== JSON.stringify(customColors) ||
    (rows !== baseRows && (rows.length !== baseRows.length ||
      rows.some((row, index) => row !== baseRows[index] && JSON.stringify(row) !== JSON.stringify(baseRows[index]))));
  useUnsavedWarning(dirty || saving);

  function canClose() {
    if (saving) return false;
    if (!dirty && !labels.drafts.dirty()) return true;
    setConfirmDiscard(true);
    return false;
  }

  function requestClose() {
    if (canClose()) onClose();
  }

  const activeProviders = [...new Set(rows.map((row) => row.provider.trim()).filter(Boolean))];
  const selectedRow = rows.find((row) => row.id === selectedRowId) ?? rows[0];
  const capsuleModels = participantLabelScope(rows).map((row, index) => ({
    key: row.id,
    name: row.name || `新条目 ${index + 1}`,
    ...(row.participant?{participantCaption:participantCaption(row),keywords:participantSearch(row)}:{}),
    provider: row.provider,
  }));

  function setSelectedRowId(id: string) {
    setTable(table => ({ ...table, selectedRowId: id }));
  }

  const updateRow = useCallback((id: string, patch: Partial<EditableRow>) => {
    setTable(table => ({ ...table, rows: table.rows.map(row => row.id === id ? { ...row, ...patch } : row) }));
  }, []);

  function addRow() {
    const row: EditableRow = {
      id: crypto.randomUUID(), name: "", provider: "", score: "", cost: "", publicApi: "null", featured: undefined, manual: true,
    };
    setTable(table => ({ ...table, rows: [...table.rows, row], selectedRowId: row.id }));
  }

  const cancelLabel = labels.cancel;
  const removeRow = useCallback((id: string) => {
    cancelLabel(id, "name");
    setTable(table => {
      const index = table.rows.findIndex(row => row.id === id);
      if (index < 0) return table;
      const next = table.rows[index + 1] ?? table.rows[index - 1];
      return {
        ...table,
        selectedRowId: table.selectedRowId === id ? next?.id ?? null : table.selectedRowId,
        rows: table.rows.filter(row => row.id !== id),
      };
    });
  }, [cancelLabel]);

  function sortRowsByScore() {
    const unranked = sortDirection === "asc" ? Infinity : -Infinity;
    const scoreOf = (row: EditableRow) => {
      const result = parseRankingInput("score", row.score, normalizedCost);
      return "value" in result && result.value !== null ? result.value : unranked;
    };
    const sorted = rows.map(row => ({ row, score: scoreOf(row) }))
      .sort((a, b) => compareMetric(a.score, b.score, sortDirection))
      .map(entry => entry.row);
    setTable(table => ({ ...table, rows: sorted, displayOrder: undefined }));
  }

  const moveRows = useCallback((from: string, to: string) => {
    setTable(table => {
      const moved = moveRankingRow(table.rows, table.rows.findIndex(row => row.id === from), table.rows.findIndex(row => row.id === to));
      return moved ? { ...table, rows: moved, displayOrder: "manual" } : table;
    });
  }, []);

  function resetRowColors() {
    setTable(table => ({
      ...table,
      rows: table.rows.map(row => row.customColor === undefined ? row : { ...row, customColor: undefined }),
    }));
  }

  function applyPaste(pasted: RankingDataset, mode: ImportMode, report: string) {
    const baseModels = pasteTarget.models;
    if (mode === "replace") {
      labels.drafts.clear();
      const imported = toPastedRows(pasted, 0, crypto.randomUUID());
      setTable({ rows: imported, displayOrder: pasted.displayOrder, selectedRowId: imported[0]?.id ?? null });
      setSortDirection(pasted.sortDirection ?? sortDirection);
    } else {
      const imported = toPastedRows(pasted, baseModels.length, crypto.randomUUID());
      const origins = new Map(pasted.models.slice(0, baseModels.length)
        .map(row => [row.rowId, row.originalMeasurement]));
      setTable(table => ({
        ...table,
        selectedRowId: table.selectedRowId ?? imported[0]?.id ?? null,
        rows: [
          ...table.rows.map(row => row.originalMeasurement || row.rowId === undefined ? row
            : { ...row, originalMeasurement: origins.get(row.rowId) }),
          ...imported,
        ],
      }));
    }
    setMetric(pasted.metric);
    setCostLabel(pasted.costLabel ?? costLabel);
    setStudioPreview(pasted.studioPreview);
    setTitle(pasted.title);
    if (mode === "replace" || normalizedSource === dataset.source) setSource(pasted.source);
    if (mode === "replace" || normalizedUrl === dataset.sourceUrl) setSourceUrl(pasted.sourceUrl);
    setFeedback(report + " 点击「保存并应用」即可更新图表。");
    return true;
  }

  function buildDraft(): RankingDataset {
    const cleanTitle = title.trim();
    const cleanMetric = metric.trim();
    if (!cleanTitle) throw new Error("请填写榜单标题。");
    if (!cleanMetric) throw new Error("请填写核心指标名称。");
    if (normalizedUrl !== "#" && !/^https?:\/\//i.test(normalizedUrl)) {
      throw new Error("来源链接必须以 http:// 或 https:// 开头，无链接请填 #。");
    }
    return {
      ...dataset,
      title: title === dataset.title ? dataset.title : cleanTitle,
      metric: metric === dataset.metric ? dataset.metric : cleanMetric,
      sortDirection: sortDirection === (dataset.sortDirection ?? "desc") ? dataset.sortDirection : sortDirection,
      displayOrder,
      studioPreview,
      source: normalizedSource,
      sourceUrl: normalizedUrl,
      costLabel: normalizedCost,
      models: rows === baseRows ? dataset.models : parseEditableRows(rows, dataset, normalizedCost),
    };
  }

  async function saveChanges(save: OverviewEditorProps["onSave"]) {
    if (saving || paste.pending) return;
    if (invalidName) {
      setSelectedRowId(invalidName.draft.rowId);
      const id = batchMode ? `editor-model-name-${invalidName.index}` : "editor-capsule-name";
      requestAnimationFrame(() => document.getElementById(id)?.focus());
      return;
    }
    if (paste.draft.text.trim()) {
      setBatchMode(true);
      paste.change({ open: true });
      setError("还有未应用的粘贴内容。请选择覆盖、追加，或清空粘贴内容后再保存。");
      requestAnimationFrame(() => document.getElementById("editor-paste-input")?.focus());
      return;
    }
    setError("");
    try {
      const next = buildDraft();
      setSaving(true);
      try {
        await save(currentProject(next));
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

  function currentProject(next: RankingDataset): RankingProject {
    return { ...board, dataset: next, customColors: colors };
  }

  function exportDraft() {
    if (invalidName) return;
    try {
      downloadJson(serializeFile(currentProject(buildDraft())), "leaderboard-unsaved.json");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  return {
    metadata: { title, setTitle, metric, setMetric, sortDirection, setSortDirection, costLabel, setCostLabel,
      source, setSource, sourceUrl, setSourceUrl },
    rows, labels, customEfforts, updateRow, addRow, removeRow, selectedRow, setSelectedRowId, capsuleModels,
    moveRows, sortRowsByScore, resetRowColors,
    activeProviders, logoWrites, artwork: board.artwork, colors, setColors, paste, pasteTarget, applyPaste, feedback, setFeedback, error, setError,
    batchMode, setBatchMode, confirmDiscard, setConfirmDiscard, dirty, canClose, requestClose,
    failedSave, saving, invalidName, exportDraft,
    handleSave: () => saveChanges(onSave),
    saveCopy: () => saveChanges(onSaveCopy),
  };
}

export type OverviewEditor = ReturnType<typeof useOverviewEditor>;
