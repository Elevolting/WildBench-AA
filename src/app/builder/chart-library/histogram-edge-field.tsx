import { useState } from "react";
import { numericText, parseDecimalNumber } from "../../../shared/ranking-number";
import { readHistogramEdges } from "../../../shared/charts/histogram";
import fieldStyles from "../editor-fields.module.css";

// Let the browser deliver the entire edit. A decimal prefix may be a different
// valid set of boundaries; validate the length before trimming or tokenizing it.
export function parseHistogramEdgeText(raw: string): number[] {
  if (raw.length > 120_000) {
    throw new RangeError("分箱边界文本超过 120000 字符，未应用。请缩短文本或用科学记数法填写。");
  }
  const tokens = raw.trim().split(/\s*[,，;；]\s*|\s+/);
  return readHistogramEdges(tokens.map(token => parseDecimalNumber(numericText(token))));
}

export function HistogramEdgeField({ edges, change }: { edges: number[]; change: (edges: number[]) => void }) {
  const [text, setText] = useState(() => edges.join(", "));
  const [error, setError] = useState("");
  return <fieldset className={fieldStyles.editorSection}><legend>自定义分箱</legend>
    <label className={fieldStyles.field}>分箱边界
      <input type="text" aria-invalid={!!error} value={text} aria-describedby="histogram-edge-help" onChange={event => {
        const field = event.currentTarget, next = field.value;
        setText(next);
        try {
          const parsed = parseHistogramEdgeText(next);
          field.setCustomValidity(""); setError(""); change(parsed);
        } catch (e) {
          const message = e instanceof Error ? e.message : "边界无效。";
          field.setCustomValidity(message); setError(message);
        }
      }} />
    </label>
    <p id="histogram-edge-help">例如 −2、0、5、10 请写成 -2, 0, 5, 10。边界须递增，最后一箱包含右界；越界和缺测单独计数。最多 65 个边界、120000 字符；无效输入不会替换上一次有效边界。</p>
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
