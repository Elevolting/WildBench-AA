import { useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { figureColumnVisualOrder, rankColumnWidthRange, validRankColumnWidth,
  type FigureFrame, type FigureRankColumn } from "../../shared/figure-frame";
import { ChoiceSelect } from "./choice-select";
import { authoredCanvasRect } from "./canvas-geometry";
import { updateFrameColumn } from "./figure-frame-draft";
import styles from "./figure-frame-editor.module.css";

export type FrameMeasure = { key: string; label: string; unit?: string; numeric: boolean };
type Props = {
  draft: FigureFrame;
  setDraft: Dispatch<SetStateAction<FigureFrame>>;
  rankMeasures?: readonly FrameMeasure[];
  initialKey?: string;
  previewRoot: RefObject<HTMLDivElement | null>;
  disabled: boolean;
  setNotice: (text: string) => void;
};

function indexMeasures(measures: readonly FrameMeasure[] | undefined) {
  const keys: string[] = [];
  const counts = new Map<string, number>();
  const byKey = new Map<string, FrameMeasure>();
  for (const measure of measures ?? []) {
    keys.push(measure.key);
    counts.set(measure.key, (counts.get(measure.key) ?? 0) + 1);
    if (!byKey.has(measure.key)) byKey.set(measure.key, measure);
  }
  return { keys, counts, byKey };
}

export function useFrameColumns({ draft, setDraft, rankMeasures, initialKey, previewRoot, disabled, setNotice }: Props) {
  const { counts: rankKeyCounts, keys: rankKeys, byKey } = useMemo(() => indexMeasures(rankMeasures), [rankMeasures]);
  const [rankKey, setRankKey] = useState(() => initialKey && rankKeyCounts.get(initialKey) === 1 ? initialKey : "");
  const [widthText, setWidthText] = useState<Record<string, string>>({});
  const hiddenRankKeys = new Set(draft.rankColumns?.filter(column => column.hidden).map(column => column.key));
  function updateColumn(key: string, patch: Partial<Omit<FigureRankColumn, "key">>) {
    if (!key || rankKeyCounts.get(key) !== 1) return;
    setDraft(prior => updateFrameColumn(prior, key, patch));
  }

  function updateRankWidth(raw: string, key: string) {
    setWidthText(prior => ({ ...prior, [key]: raw }));
    if (raw === "" || validRankColumnWidth(Number(raw))) updateColumn(key, { width: raw ? Number(raw) : undefined });
  }
  function canResize(key: string) {
    return !disabled && rankKeyCounts.get(key) === 1 && !hiddenRankKeys.has(key);
  }
  function resizeColumn(key: string, width: number) {
    if (!canResize(key)) return;
    setRankKey(key);
    updateRankWidth(String(width), key);
  }
  function fitRankWidth(key: string) {
    const root = previewRoot.current;
    if (!root || !canResize(key)) return;
    const doc = root.ownerDocument;
    const win = doc.defaultView;
    const ctx = doc.createElement("canvas").getContext("2d");
    const cells = Array.from(root.querySelectorAll<HTMLTableCellElement>("[data-rank-fit-key]"))
      .filter(cell => cell.dataset.rankFitKey === key);
    if (!win || !ctx || !cells.length) {
      setNotice("暂时无法读取数值表预览，请手动填写列宽。");
      return;
    }
    if (doc.fonts?.status === "loading") {
      setNotice("字体正在加载，请稍后再试。");
      return;
    }
    // Each value or header/unit line is measured as unwrapped text. Use
    // the actual preview fonts, not wrapped-cell width or scrollWidth.
    let target: number = rankColumnWidthRange[0];
    for (const cell of cells) {
      const css = win.getComputedStyle(cell);
      const inset = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight) +
        parseFloat(css.borderLeftWidth) + parseFloat(css.borderRightWidth);
      const minimum = Number(cell.dataset.rankFitMin ?? 0);
      const parts = Array.from(cell.querySelectorAll<HTMLElement>(cell.tagName === "TH" ? "[data-rank-fit-text]" : "[data-rank-fit-value], b[data-figure-numeric-token]"));
      let width = 60;
      for (const part of parts.length ? parts : [cell]) {
        const decimal = part.querySelector<HTMLElement>("[data-figure-decimal-value]");
        if (decimal) {
          // The inline grid reserves the longest fractional tail, even on whole numbers.
          width = Math.max(width, authoredCanvasRect(decimal).width);
          continue;
        }
        const font = win.getComputedStyle(part);
        ctx.font = `${font.fontStyle} ${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
        const text = part.textContent?.trim() ?? "";
        const spacing = parseFloat(font.letterSpacing) || 0;
        width = Math.max(width, ctx.measureText(text).width + Math.max(0, Array.from(text).length - 1) * spacing);
      }
      target = Math.max(target, minimum, Math.ceil(width + inset));
    }
    const max = rankColumnWidthRange[1];
    const bounded = Math.min(max, target);
    resizeColumn(key, bounded);
    setNotice(target > max ? `已用最大列宽 ${max} 像素，过长内容会换行。` : `草稿已适宽至 ${bounded} 像素。`);
  }
  const widthsValid = Object.values(widthText).every(raw => raw === "" || validRankColumnWidth(Number(raw)));
  return { rankKey, setRankKey, byKey, rankKeys, rankKeyCounts, hiddenRankKeys, widthText,
    valid: widthsValid, clearWidths: () => setWidthText({}),
    resize: { enabled: canResize, width: resizeColumn, fit: fitRankWidth },
    changeColumn: (patch: Partial<Omit<FigureRankColumn, "key">>) => updateColumn(rankKey, patch),
    updateRankWidth: (raw: string) => updateRankWidth(raw, rankKey) };
}

type ColumnProps = Pick<Props, "draft" | "setDraft"> & {
  id: string;
  columns: ReturnType<typeof useFrameColumns>;
  canPreview: boolean;
  nativeMatrixTable?: boolean;
};

export function FrameColumnFields({ id, columns, draft, setDraft, canPreview, nativeMatrixTable }: ColumnProps) {
  const { rankKey, setRankKey, byKey, rankKeys, rankKeyCounts, hiddenRankKeys, changeColumn, widthText, updateRankWidth } = columns;
  const selectedRank = byKey.get(rankKey);
  const unambiguousOrder = rankKeys.length > 1 && rankKeys.length <= 64 && rankKeyCounts.size === rankKeys.length;
  const authoredOrder = figureColumnVisualOrder(rankKeys, draft.rankOrder).map(i => rankKeys[i]);
  const draggedRank = useRef<string | null>(null);
  const activeRankPosition = authoredOrder.indexOf(rankKey);
  const canHideRank = rankKeyCounts.get(rankKey) === 1 &&
    rankKeys.some(key => key !== rankKey && !hiddenRankKeys.has(key));
  const chosenColumn = draft.rankColumns?.find(item => item.key === rankKey);
  function moveRank(from: string, to: string) {
    if (!unambiguousOrder || from === to || !authoredOrder.includes(from) || !authoredOrder.includes(to)) return;
    const next = authoredOrder.filter(key => key !== from);
    next.splice(authoredOrder.indexOf(to), 0, from);
    setDraft(prior => next.every((key, index) => key === rankKeys[index])
      ? withoutRankOrder(prior) : { ...prior, rankOrder: next });
  }
  function withoutRankOrder(frame: FigureFrame): FigureFrame {
    const { rankOrder, ...kept } = frame;
    void rankOrder;
    return kept;
  }

  return <>
    {rankKeys.length > 1 && <fieldset className={styles.full}>
      <legend>成品列序</legend>
      <details className={styles.full}>
        <summary>拖动调整列序</summary>
        {unambiguousOrder ? <>
          <p>拖动左侧手柄，或用下方前移／后移按钮。仅改变成品表格的列序。</p>
          <ol className={styles.rankOrderList} aria-label="成品指标列序">
            {authoredOrder.map(key => <li key={key} onDragOver={event => {
              if (draggedRank.current) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }
            }} onDrop={event => {
              const from = draggedRank.current;
              if (!from) return;
              event.preventDefault(); draggedRank.current = null; moveRank(from, key);
            }}>
              <span className={styles.rankDragGrip} aria-hidden="true" draggable onDragStart={event => {
                draggedRank.current = key;
                event.dataTransfer.setData("text/plain", "");
                event.dataTransfer.effectAllowed = "move";
              }} onDragEnd={() => { draggedRank.current = null; }}>⋮⋮</span>
              <span>{byKey.get(key)?.label}{hiddenRankKeys.has(key) ? "（已隐藏）" : ""}</span>
            </li>)}
          </ol>
        </> : <p>指标身份相同或数量超出限制，不能调整列序。</p>}
        {draft.rankOrder && <button type="button" onClick={() => setDraft(withoutRankOrder)}>恢复原始列序</button>}
      </details>
    </fieldset>}
    <fieldset className={styles.full}>
      <legend>数值列排版（仅当前作品）</legend>
      <label>选择指标列
        <ChoiceSelect id={id + "-rank-column"} aria-label="选择指标列" value={rankKey}
          options={[{ value: "", label: "请选择指标" }, ...Array.from(byKey.values(), m => ({
            value: m.key, label: m.label + (hiddenRankKeys.has(m.key) ? "（已隐藏）" : ""),
            disabled: rankKeyCounts.get(m.key) !== 1,
          }))]}
          onChange={setRankKey} />
      </label>
      {selectedRank && <>
        <p>原指标为 {selectedRank.label}</p>
        {unambiguousOrder && <div className={styles.actions}>
          <button type="button" disabled={activeRankPosition < 1}
            onClick={() => moveRank(rankKey, authoredOrder[activeRankPosition - 1])}>前移指标列</button>
          <button type="button" disabled={activeRankPosition < 0 || activeRankPosition >= authoredOrder.length - 1}
            onClick={() => moveRank(rankKey, authoredOrder[activeRankPosition + 1])}>后移指标列</button>
        </div>}
        <label>
          <input type="checkbox" aria-label="从成品表格隐藏此列" checked={chosenColumn?.hidden === true}
            disabled={!chosenColumn?.hidden && !canHideRank}
            onChange={event => changeColumn({ hidden: event.currentTarget.checked ? true : undefined })} />
          从成品表格隐藏此列
        </label>
        {!chosenColumn?.hidden && !canHideRank && <small>{rankKeyCounts.get(rankKey) === 1 ? "至少保留一列指标。" : "指标身份相同，无法单独隐藏。"}</small>}
        <p>隐藏只影响表格与该表的图片，计算和源数据导出仍使用全部指标。</p>
        <label>显示简称
          <input id={id + "-rank-alias"} aria-label="显示简称" type="text" maxLength={32} placeholder="留空显示原名"
            key={rankKey} defaultValue={chosenColumn?.alias ?? ""}
            onChange={event => changeColumn({ alias: event.currentTarget.value.trim() || undefined })} />
        </label>
        <small>保持手动列宽时，长表头可填「显示简称」。数值和符号不会拆行，过窄的列会保留数值所需宽度。</small>
        <label>分组表头
          <input id={id + "-rank-group"} aria-label="分组表头" type="text" maxLength={32} placeholder="留空不分组"
            key={rankKey} defaultValue={chosenColumn?.headerGroup ?? ""}
            onChange={event => changeColumn({ headerGroup: event.currentTarget.value.trim() || undefined })} />
        </label>
        <small>连续可见列填同一分组名会合并表头，原指标、单位和排序不变。</small>
        <label>列宽（像素）
          <input id={id + "-rank-width"} aria-label="列宽（像素）" type="number" placeholder="自动"
            min={rankColumnWidthRange[0]} max={rankColumnWidthRange[1]} step={1}
            value={widthText[rankKey] ?? chosenColumn?.width ?? ""} onChange={event => updateRankWidth(event.currentTarget.value)} />
        </label>
        <label>拖动调整列宽
          <input id={id + "-rank-slider"} type="range" aria-label="拖动调整列宽" aria-valuetext={chosenColumn?.width ? `${chosenColumn.width} 像素` : "自动列宽"}
            min={rankColumnWidthRange[0]} max={rankColumnWidthRange[1]} step={1}
            value={chosenColumn?.width ?? Math.max(rankColumnWidthRange[0], 60 + 2 * (draft.table?.paddingX ?? 8))}
            onChange={event => updateRankWidth(event.currentTarget.value)} onDoubleClick={() => columns.resize.fit(rankKey)} />
        </label>
        {canPreview && <button type="button" id={id + "-rank-fit"} onClick={() => columns.resize.fit(rankKey)}
          disabled={chosenColumn?.hidden || rankKeyCounts.get(rankKey) !== 1}>适合内容</button>}
        {chosenColumn?.hidden && <small>此列当前隐藏，恢复显示后才能按内容适宽。</small>}
        {selectedRank.numeric && <label>显示小数位
          <ChoiceSelect id={id + "-rank-digits"} aria-label="显示小数位" value={chosenColumn?.digits?.toString() ?? ""}
            options={[{ value: "", label: "原格式" }, ...Array.from({ length: 9 }, (_, n) => ({ value: String(n), label: String(n) + " 位" }))]}
            onChange={next => changeColumn({ digits: next === "" ? undefined : Number(next) })} />
        </label>}
        {selectedRank.unit && <label>
          <input type="checkbox" checked={chosenColumn?.showUnit === true} aria-label="在表头显示原单位"
            onChange={event => changeColumn({ showUnit: event.currentTarget.checked ? true : undefined })} />
          在表头显示原单位（{selectedRank.unit}）
        </label>}
        {!nativeMatrixTable && <label>显示排名与数值
          <ChoiceSelect id={id + "-rank-content"} aria-label="显示排名与数值" value={chosenColumn?.content ?? ""}
            options={[{ value: "", label: "排名和数值" }, { value: "rank", label: "仅排名" }, { value: "score", label: "仅数值" }]}
            onChange={next => changeColumn({ content: next === "rank" || next === "score" ? next : undefined })} />
        </label>}
        <label>横向对齐
          <ChoiceSelect id={id + "-rank-align"} aria-label="横向对齐" value={chosenColumn?.align ?? ""}
            options={[{ value: "", label: "默认" }, { value: "start", label: "左对齐" },
              { value: "center", label: "居中" }, { value: "end", label: "右对齐" },
              ...(selectedRank.numeric ? [{ value: "decimal", label: "按小数点对齐" }] : [])]}
            onChange={next => changeColumn({ align: next === "start" || next === "center" || next === "end" || next === "decimal" && selectedRank.numeric ? next : undefined })} />
        </label>
        <label>纵向对齐
          <ChoiceSelect id={id + "-rank-vertical"} aria-label="纵向对齐" value={chosenColumn?.vertical ?? ""}
            options={[{ value: "", label: "默认" }, { value: "top", label: "贴上" },
              { value: "middle", label: "居中" }, { value: "bottom", label: "贴下" }]}
            onChange={next => changeColumn({ vertical: next === "top" || next === "middle" || next === "bottom" ? next : undefined })} />
        </label>
        <p>仅改变图上的写法，不改原值、单位或名次。</p>
      </>}
    </fieldset>
  </>;
}
