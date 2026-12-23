import type { MetricChartSpec, MetricRow } from "../../chart-library/chart-spec";
import type { MatrixAppearance, MatrixDraft, MatrixPosterSettings, NewMatrixParticipant } from "../../matrix-store";
import type { MatrixPresentation } from "../../matrix-presentation";
import type { MatrixSession } from "./studio-matrix-session";
import type { ModelPreset } from "../../model-preset-entries";
import { matrixRowAction, withoutRow, type MatrixRowAction } from "./matrix-edits";
import { matrixEditAxesMatch } from "./matrix-record-lease";

export function useMatrixEditing(session: MatrixSession, visibleIndices: readonly number[]) {
  const { saved, setError, commitDraft, currentDraft, presentationRef, replaceMatrix } = session;
  const { spec } = saved.draft;
  function updatePresentation(patch: Partial<MatrixPresentation>) {
    if (saved.issue) return;
    const next = { ...presentationRef.current, ...patch };
    void replaceMatrix({ ...currentDraft(), presentation: next });
  }

  function commitSpec(updater: (current: MetricChartSpec) => MetricChartSpec) {
    const current = currentDraft();
    const spec = updater(current.spec);
    const append = current.rowIds && spec.rows.length === current.spec.rows.length + 1;
    return commitDraft({ ...current, spec,
      ...(append && current.rowIds && { rowIds: [...current.rowIds, crypto.randomUUID()] }),
    });
  }

  function updateAppearance(patch: Partial<MatrixAppearance>) {
    const current = currentDraft();
    return commitDraft({ ...current, presentation: presentationRef.current, appearance: { ...current.appearance, ...patch } });
  }

  function selectHighlight(role: "protagonistIndex" | "comparisonIndex", value: string) {
    const index = value === "" ? null : Number(value);
    const other = role === "protagonistIndex" ? "comparisonIndex" : "protagonistIndex";
    const current = currentDraft();
    if (index !== null && index === current.appearance[other]) return;
    updateAppearance({ [role]: index });
  }

  function savePosterSettings(patch: Partial<MatrixPosterSettings>) {
    const { posterSettings } = currentDraft().appearance;
    updateAppearance({ posterSettings: { ...posterSettings, ...patch } });
  }

  function editableParticipationDraft(metricIndex: number): MatrixDraft | null {
    const current = currentDraft();
    if (!spec.measures[metricIndex] || current.spec.measures !== spec.measures ||
        current.spec.rows.length !== spec.rows.length) {
      setError("指标列或模型行正在更新。请等待对比表更新后，再编辑。");
      return null;
    }
    return current;
  }

  async function saveMetricParticipation(metricIndex: number, rowIndices: readonly number[] | null): Promise<boolean> {
    const current = editableParticipationDraft(metricIndex);
    if (current === null) return false;
    const next = { ...current.appearance.participation };
    if (rowIndices === null) delete next[metricIndex];
    else {
      const hiddenParticipants = (next[metricIndex] ?? current.spec.rows.map((_, index) => index))
        .filter(index => current.spec.rows[index].hidden);
      next[metricIndex] = [...rowIndices.map(index => visibleIndices[index]), ...hiddenParticipants];
    }
    return updateAppearance({ participation: next });
  }

  async function addMetricParticipant(metricIndex: number, participant: NewMatrixParticipant): Promise<boolean> {
    const current = editableParticipationDraft(metricIndex);
    if (current === null) return false;
    const { rows, measures } = current.spec;
    const name = participant.name.trim();
    const provider = participant.provider.trim();
    if (!name || !provider) {
      setError("请输入模型或 Agent 的名称与厂商。");
      return false;
    }
    if (rows.some(row => row.name.trim().toLowerCase() === name.toLowerCase() &&
        row.provider.trim().toLowerCase() === provider.toLowerCase())) {
      setError(`「${name}」已在矩阵中，请通过已有条目选入参评名单。`);
      return false;
    }
    const values = measures.map((_, index) => index === metricIndex ? participant.score : null);
    const row = { name, provider, group: provider, values, publicApi: null };
    const all = rows.map((_, index) => index);
    const next = { ...current.appearance.participation };
    measures.forEach((_, index) => {
      const selected = next[index];
      if (index === metricIndex) {
        if (selected !== undefined) next[index] = [...selected, rows.length];
      } else if (selected === undefined) {
        next[index] = all;
      }
    });
    return commitDraft({
      ...current,
      spec: { ...current.spec, rows: [...rows, row] },
      ...(current.rowIds && { rowIds: [...current.rowIds, crypto.randomUUID()] }),
      presentation: presentationRef.current,
      appearance: { ...current.appearance, participation: next },
    });
  }

  function setRowColor(index: number, value: string | null) {
    const current = currentDraft();
    if (current.spec.measures !== spec.measures || current.spec.rows.length !== spec.rows.length || !spec.rows[index]) {
      setError("对比表结构正在更新。请等待对比表更新后，再编辑模型颜色。");
      return Promise.resolve(false);
    }
    const next = { ...current.appearance.rowColorOverrides };
    if (value === null) delete next[`row-${index}`];
    else next[`row-${index}`] = value;
    return updateAppearance({ rowColorOverrides: next });
  }

  function updateRow(rowIndex: number, patch: Partial<MetricRow>) {
    const current = currentDraft();
    if (!matrixEditAxesMatch(saved.draft,current) || !current.spec.rows[rowIndex] || !spec.rows[rowIndex]) {
      setError("对比表结构正在更新。请等待对比表更新后，再编辑模型。");
      return Promise.resolve(false);
    }
    return commitSpec(snapshot => ({
      ...snapshot,
      rows: snapshot.rows.map((row, index) => index === rowIndex ? { ...row, ...patch } : row),
    }));
  }

  async function updateCellValue(metricIndex: number, rowIndex: number, score: number | null): Promise<boolean> {
    const current = editableParticipationDraft(metricIndex);
    if (current === null) return false;
    if (!current.spec.rows[rowIndex]) {
      setError("模型行已不存在，请确认当前对比表后再编辑分数。");
      return false;
    }
    return commitDraft({
      ...current,
      spec: {
        ...current.spec,
        rows: current.spec.rows.map((row, index) => index === rowIndex
          ? { ...row, values: row.values.map((value, column) => column === metricIndex ? score : value) }
          : row),
      },
    });
  }

  function addRow() {
    commitSpec((current) => ({
      ...current,
      rows: [
        ...current.rows,
        {
          name: `新模型 ${current.rows.length + 1}`,
          provider: "OpenAI",
          group: "OpenAI",
          values: current.measures.map(() => null),
          publicApi: true,
        },
      ],
    }));
  }

  function addPresetModel({ name, provider }: ModelPreset) {
    commitSpec((current) => ({
      ...current,
      rows: [...current.rows, { name, provider, group: provider, values: current.measures.map(() => null), publicApi: null }],
    }));
  }

  async function removeRow(index: number) {
    const current = currentDraft();
    if (current.privateHandoff && current.spec.selection !== undefined) {
      const id = saved.draft.rowIds?.[index];
      if (!id) return setError("未找到同一行，未删除。");
      await editStableRow(id, "delete");
      return;
    }
    if (current.spec.measures !== spec.measures || current.spec.rows.length !== spec.rows.length) {
      setError("对比表结构正在更新。请等待对比表更新后，再删除模型行。");
      return;
    }
    if (current.spec.rows.length <= 1) {
      setError("对比表至少需要保留 1 行模型。");
      return;
    }
    setError("");
    await commitDraft(withoutRow(current, index));
  }

  async function editStableRow(rowId: string, action: MatrixRowAction | "visibility" | "delete") {
    const current=currentDraft();
    const index=current.rowIds?.indexOf(rowId)??-1;
    if(current!==saved.draft||index<0||saved.issue||session.saveStatus.state!=="saved") {
      setError("当前作品或该行已改变，请重新打开行操作。");
      return false;
    }
    setError("");
    try{
      if(action==="delete"){
        if(current.spec.rows.length<=1)throw new Error("对比表至少需要保留 1 行模型。");
        return await commitDraft(withoutRow(current,index));
      }
      if(action==="visibility"){
        const rows=current.spec.rows.map((row,i)=>i===index?{...row,hidden:row.hidden?undefined:true}:row);
        return await commitDraft({...current,spec:{...current.spec,rows}});
      }
      const next=matrixRowAction(current,rowId,action,action==="up"||action==="down"?undefined:crypto.randomUUID());
      return next===current||await commitDraft(next);
    }catch(issue){
      setError(issue instanceof Error?issue.message:"行操作未保存。");
      return false;
    }
  }

  return {
    editStableRow,
    commitSpec, updatePresentation, updateAppearance, selectHighlight,
    savePosterSettings, saveMetricParticipation, addMetricParticipant, setRowColor, updateRow, updateCellValue,
    addRow, addPresetModel, removeRow,
  };
}

export type MatrixEditing = ReturnType<typeof useMatrixEditing>;
