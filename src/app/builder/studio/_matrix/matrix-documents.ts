import { checkArtworkImages } from "../../matrix-artwork";
import { releasePresets } from "../../../../shared/catalog/charts/release-presets";
import type { MetricChartSpec } from "../../../../shared/charts/chart-spec";
import { defaultMeasureWeights } from "../../weighted-ranking";
import { listMatrixDocuments } from "./matrix-directory";
import { decodeMatrixDraft, defaultMatrixAppearance, loadSavedMatrix, type MatrixDraft, type SavedMatrix } from "../../matrix-store";

interface MatrixPresetOption {
  id: string;
  label: string;
  spec: MetricChartSpec;
  separateDraft: boolean;
}

export const MATRIX_PRESETS: readonly MatrixPresetOption[] = releasePresets
  .filter((item): item is typeof item & { spec: MetricChartSpec } => "measures" in item.spec)
  .map((item) => ({
    id: item.id,
    label: item.shortLabel,
    spec: item.spec,
    separateDraft: item.separateDraft === true,
  }));

export function createDraft(spec: MetricChartSpec, presetId: string): MatrixDraft {
  return {
    spec: { ...spec, kind: "matrix" }, presetId, weights: defaultMeasureWeights(spec.measures),
    sortByWeighted: false, appearance: defaultMatrixAppearance,
  };
}

function migrateLegacyDraft(spec: MetricChartSpec, draftId: string | null): MatrixDraft {
  const matches = MATRIX_PRESETS.filter((item) => (draftId === null ? !item.separateDraft : item.id === draftId) &&
    item.spec.title === spec.title && item.spec.source === spec.source &&
    item.spec.referenceUrl === spec.referenceUrl &&
    item.spec.measures.length === spec.measures.length &&
    item.spec.measures.every((measure, index) => measure.label === spec.measures[index].label));
  const preset = matches.length === 1 ? matches[0] : undefined;
  const measures = spec.measures.map((measure, index) => {
    const role = preset?.spec.measures[index].role;
    return measure.role === undefined && role !== undefined ? { ...measure, role } : measure;
  });
  return createDraft({ ...spec, measures }, preset?.id ?? draftId ?? "custom-saved");
}

export async function readMatrixDocument(text: string): Promise<MatrixDraft> {
  const draft = decodeMatrixDraft(text, spec => migrateLegacyDraft(spec, null));
  if (draft.artwork) await checkArtworkImages(draft.artwork);
  return draft;
}

export function readMatrixSlot(draftId: string | null): SavedMatrix {
  const fallback = MATRIX_PRESETS.find((item) => item.id === draftId) ?? MATRIX_PRESETS[0];
  const saved = loadSavedMatrix(createDraft(fallback.spec, fallback.id), draftId, (spec) => migrateLegacyDraft(spec, draftId));
  if (draftId !== null && saved.raw === null && saved.issue === null && !MATRIX_PRESETS.some(item => item.separateDraft && item.id === draftId)) {
    return { ...saved, issue: "此浏览器没有该矩阵作品，请选择已有作品或导入作品文件。" };
  }
  return saved;
}

export function readMatrixDirectory() {
  try {
    return { documents: listMatrixDocuments(), issue: null };
  } catch (error) {
    return { documents: [], issue: error instanceof Error ? error.message : String(error) };
  }
}

export function createBlankDraft(): MatrixDraft {
  const next: MetricChartSpec = {
    kind: "matrix",
    title: "自定义多基准模型对比表",
    description: "自由增删基准列与模型行，每列最优成绩自动加粗高亮。",
    source: "自定义评测对比表",
    referenceUrl: "#",
    measures: [
      { label: "基准 A", format: "percent", better: "higher", scale: "linear", reversed: false },
      { label: "基准 B", format: "percent", better: "higher", scale: "linear", reversed: false },
      { label: "基准 C", format: "percent", better: "higher", scale: "linear", reversed: false },
    ],
    rows: [
      { name: "Model Alpha", provider: "Anthropic", group: "Anthropic", values: [88.5, 82.0, 91.2], publicApi: true },
      { name: "Model Beta", provider: "OpenAI", group: "OpenAI", values: [86.2, 85.4, 89.0], publicApi: true },
      { name: "Model Gamma", provider: "Google", group: "Google", values: [84.9, 83.8, 92.4], publicApi: true },
    ],
  };
  return createDraft(next, "custom-blank");
}
