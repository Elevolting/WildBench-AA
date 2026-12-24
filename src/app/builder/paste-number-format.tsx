import type { PasteNumberFormat } from "../../shared/ranking-import";
import fieldStyles from "./editor-fields.module.css";

export function PasteNumberFormatField({ id, value, onChange }: {
  id: string;
  value: PasteNumberFormat;
  onChange: (format: PasteNumberFormat) => void;
}) {
  return (
    <label className={fieldStyles.field}>
      数字格式
      <select id={id} value={value} onChange={event => {
        const format = event.currentTarget.value;
        if (format === "decimal-point" || format === "decimal-comma") onChange(format);
      }}>
        <option value="decimal-point">小数点（1,234.56）</option>
        <option value="decimal-comma">小数逗号（1.234,56）</option>
      </select>
    </label>
  );
}
