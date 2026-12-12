import type { RankedModel, SortDirection } from "../../shared/ranking";
import type { PasteScoreColumn } from "../../shared/ranking-import";
export type { PasteNumberFormat, PasteScoreColumn } from "../../shared/ranking-import";

export interface ParsedTableResult {
  models: RankedModel[];
  skippedRows: string[];
  unparsedFields: string[];
  metric?: string;
  costLabel?: string;
  mappedScore?: true;
  defaultExportCostLabel?: true;
  sourceDirection?: SortDirection;
  legacyScoreColumn?: PasteScoreColumn;
}

export interface PasteScoreMappingNeeded {
  scoreColumns: PasteScoreColumn[];
  sourceCostLabel: string | null;
}
